import assert from "node:assert/strict";
import { SECTOR_ANGLE, boundaryRadius, collectWalls, contentId, createWorld, getCell, lapRadii, offsetsForStep, sectorAngles, worldPose } from "../js/world.js";
import {
  CATCH_RADIUS,
  COSTS,
  PLOTS,
  RELIC_LINES,
  TURN_DURATION_MS,
  canPay,
  CHEST,
  createSim,
  hideStartedInTime,
  nearChest,
  transferChest,
  inViewCone,
  nearestPlot,
  nextOffer,
  nearHearth,
  sightRange,
  statsFromBuildings,
  tryBuild,
  tryCraft,
  update,
  wardenSees,
} from "../js/sim.js";

const empty = { sap: 0, stone: 0, relics: 0 };
assert.equal(canPay(empty, COSTS.workshop), false);
assert.equal(canPay({ sap: 3, stone: 2, relics: 0 }, COSTS.workshop), true);
assert.equal(nextOffer({ workshop: 0, lantern: 0, trail: 0, map: 0 }, "workshop").rank, 1);
assert.equal(nextOffer({ workshop: 1, lantern: 0, trail: 0, map: 0 }, "workshop"), null);
assert.equal(nextOffer({ workshop: 0, lantern: 1, trail: 0, map: 0 }, "lantern").rank, 2);
assert.equal(nextOffer({ workshop: 0, lantern: 2, trail: 0, map: 0 }, "lantern"), null);

assert.equal(nextOffer({ workshop: 1, lantern: 2, trail: 2, map: 1 }, "trail").rank, 3);
assert.equal(nextOffer({ workshop: 1, lantern: 2, trail: 3, map: 1 }, "trail"), null);
const bright = statsFromBuildings({ workshop: 1, lantern: 2, trail: 3, map: 1 });
assert.ok(bright.coneAngle > (74 * Math.PI) / 180);
assert.ok(bright.brightness > 1);
assert.ok(bright.speed > 108);
assert.ok(bright.warnRadius > 120);
assert.equal(bright.staminaMax, 170);
assert.equal(bright.breathMax, 170);

assert.equal(hideStartedInTime(true, false), false);
assert.equal(hideStartedInTime(false, true), false);
assert.equal(hideStartedInTime(false, false), true);
assert.equal(inViewCone({ x: 0, y: 0 }, 0, { x: 40, y: 0 }), true);
assert.equal(inViewCone({ x: 0, y: 0 }, Math.PI, { x: 40, y: 0 }), false);

const workshop = PLOTS.find((plot) => plot.id === "workshop");
const world = createWorld();
const sim = createSim(world, null);
sim.player = { place: "glade", ring: 0, r: workshop.r, angle: workshop.angle };
assert.equal(nearestPlot(sim.player).id, "workshop");
sim.inventory.sap = 3;
sim.inventory.stone = 2;
assert.equal(tryBuild(sim, 0), true);
assert.equal(sim.buildings.workshop, 1);
assert.equal(sim.inventory.sap, 0);

sim.inventory.sap = 4;
sim.inventory.stone = 4;
sim.inventory.relics = 1;
tryCraft(sim, "exit", 0);
tryCraft(sim, "trap", 0);
assert.equal(sim.inventory.hasExitKey, true);
assert.equal(sim.inventory.traps, 1);
tryCraft(sim, "exit", 0);
assert.equal(sim.inventory.hasExitKey, true);

sim.player = { place: "ring", ring: 1, r: 200, angle: 1 };
const input = {
  up: false, down: false, left: false, right: false,
  aim: null, spaceEdge: false, useEdge: false, placeEdge: true, hide: false, debugEdge: false,
};
update(sim, input, 0.016, 1000);
assert.equal(sim.inventory.traps, 0);
assert.equal(sim.traps.length, 1);

sim.enemy.r = sim.traps[0].r;
sim.enemy.angle = sim.traps[0].angle;
input.placeEdge = false;
update(sim, input, 0.016, 2000);
assert.equal(sim.traps.length, 0);
assert.ok(sim.enemy.stunUntil > 2000);

const exit = world.exit;
const radii = lapRadii(exit.ring, exit.lap);
sim.inventory.hasExitKey = true;
sim.player = {
  place: "ring",
  ring: exit.ring,
  r: (radii.inner + radii.outer) / 2,
  angle: (exit.sector + 0.5) * SECTOR_ANGLE,
};
input.useEdge = true;
update(sim, input, 0.016, 3000);
assert.equal(sim.won, true);
assert.equal(sim.inventory.hasExitKey, false);

const bare = createSim(createWorld(), null);
bare.inventory.sap = 5;
bare.inventory.stone = 5;
bare.inventory.relics = 2;
tryCraft(bare, "exit", 0);
tryCraft(bare, "trap", 0);
assert.equal(bare.inventory.hasExitKey, false);
assert.equal(bare.inventory.traps, 0);

function stillInput(hide) {
  return {
    up: false, down: false, left: false, right: false,
    aim: null, spaceEdge: false, useEdge: false, placeEdge: false, hide, debugEdge: false,
  };
}

const late = createSim(createWorld(), null);
late.player = { place: "ring", ring: 1, r: 255, angle: 1 };
late.enemy.r = 255;
late.enemy.angle = 1;
late.inventory.hasExitKey = true;
update(late, stillInput(true), 0.016, 5000);
assert.equal(late.player.place, "glade");
assert.equal(late.bags.length, 1);
assert.equal(late.bags[0].hasExitKey, true);
assert.equal(late.falls, 1);

const ducked = createSim(createWorld(), null);
ducked.player = { place: "ring", ring: 1, r: 255, angle: 1 };
ducked.enemy.stunUntil = 1e12;
ducked.enemy.r = 255;
ducked.enemy.angle = 3;
ducked.inventory.hasExitKey = true;
update(ducked, stillInput(true), 0.016, 6000);
assert.equal(ducked.hidInTime, true);
ducked.enemy.angle = 1;
update(ducked, stillInput(true), 0.016, 6200);
assert.equal(ducked.player.place, "ring");
assert.equal(ducked.inventory.hasExitKey, true);
assert.equal(ducked.bags.length, 0);

const look = createSim(createWorld(), null);
look.offsets = { 1: 0, 2: 0, 3: 0, 4: 0 };
look.player = { place: "ring", ring: 1, r: 200, angle: 1 };
look.enemy.ring = 1;
look.enemy.r = 200;
look.enemy.angle = 1.2;
const watcher = worldPose(look.enemy, look.offsets);
const quarry = worldPose(look.player, look.offsets);
look.enemy.facing = Math.atan2(quarry.y - watcher.y, quarry.x - watcher.x);
assert.equal(wardenSees(look, look.offsets, []), true);
look.enemy.facing += Math.PI;
assert.equal(wardenSees(look, look.offsets, []), false);
look.hiding = true;
look.hidInTime = true;
look.enemy.facing -= Math.PI;
assert.equal(wardenSees(look, look.offsets, []), false);

const paced = createSim(createWorld(), null);
paced.player = { place: "glade", ring: 0, r: 30, angle: 0 };
paced.stamina = 100;
update(paced, { ...stillInput(false), sprint: true, right: true }, 0.5, 1000);
assert.ok(paced.stamina < 100);
assert.equal(paced.sprinting, true);
assert.equal(paced.breath, 100);

const held = createSim(createWorld(), null);
held.player = { place: "ring", ring: 1, r: 200, angle: 1 };
held.enemy.stunUntil = 1e12;
held.enemy.angle = 4;
held.breath = 30;
update(held, stillInput(true), 1, 4000);
assert.equal(held.hiding, true);
assert.ok(held.breath < 30);
update(held, stillInput(true), 2, 5000);
assert.equal(held.hiding, false);
assert.equal(held.breathless, true);

const trapWorld = createWorld();
const trapSim = createSim(trapWorld, null);
trapSim.enemy.stunUntil = 1e15;
const snare = trapWorld.cells[1].find((cell) => !cell.key && !cell.exit);
snare.hazard = "snare";
snare.hazardSprung = false;
const snareR = lapRadii(1, snare.lap);
trapSim.player = {
  place: "ring",
  ring: 1,
  r: (snareR.inner + snareR.outer) / 2,
  angle: (snare.sector + 0.5) * SECTOR_ANGLE,
};
trapSim.stamina = 80;
update(trapSim, { ...stillInput(false), up: true }, 0.05, 2000);
assert.equal(snare.hazardSprung, false);
update(trapSim, { ...stillInput(false), sprint: true, up: true }, 0.05, 2200);
assert.equal(snare.hazardSprung, true);
assert.ok(trapSim.slowUntil > 2200);
assert.equal(trapSim.sprung.has(contentId(1, snare.lap, snare.sector)), true);

const relic = getCell(trapWorld, 1, 0, 0);
relic.relic = true;
relic.line = 0;
relic.sap = 0;
relic.stone = 0;
relic.key = false;
trapSim.player = {
  place: "ring",
  ring: 1,
  r: (lapRadii(1, 0).inner + lapRadii(1, 0).outer) / 2,
  angle: 0.5 * SECTOR_ANGLE,
};
update(trapSim, stillInput(false), 0.016, 3000);
assert.equal(trapSim.inventory.relics >= 1, true);
assert.match(trapSim.note, /rings turn/);
assert.ok(trapSim.journal.includes(0));

const dim = createSim(createWorld(), null);
dim.player = { place: "ring", ring: 2, r: 500, angle: 1 };
assert.ok(sightRange(dim) < dim.stats.viewDistance);
dim.player.ring = 1;
assert.equal(sightRange(dim), dim.stats.viewDistance);

const crafted = createSim(createWorld(), null);
crafted.buildings.workshop = 1;
crafted.inventory.relics = 1;
tryCraft(crafted, "lure", 0);
assert.equal(crafted.inventory.lures, 1);
assert.equal(crafted.inventory.relics, 0);
crafted.player = { place: "ring", ring: 1, r: 220, angle: 1 };
crafted.facing = 1;
crafted.enemy.stunUntil = 1e15;
update(crafted, { ...stillInput(false), throwEdge: true }, 0.016, 4000);
assert.equal(crafted.inventory.lures, 0);
assert.ok(crafted.lure);
assert.equal(crafted.lure.ring, 1);

const hunted = createSim(createWorld(), null);
hunted.player = { place: "glade", ring: 0, r: 22, angle: 1 };
hunted.bags = [{
  id: "bag-9",
  place: "ring",
  ring: 1,
  r: 240,
  angle: 2,
  sap: 2,
  stone: 0,
  relics: 0,
  keys: { 2: false, 3: false, 4: false },
  hasExitKey: false,
  traps: 0,
  lures: 0,
}];
update(hunted, stillInput(false), 0.05, 7000);
assert.equal(hunted.enemy.interest, "bag");

const doorway = createSim(createWorld(), null);
const boundary = boundaryRadius(1);
doorway.player = {
  place: "ring",
  ring: 1,
  r: boundary - 20,
  angle: (2 + 0.5) * SECTOR_ANGLE,
};
doorway.lastStep = -1;
doorway.enemy.stunUntil = 1e15;
update(doorway, stillInput(false), 0.016, 1000);
assert.ok(doorway.player.r <= boundary - 60);
assert.match(doorway.note, /shoves you back/);

const caller = createSim(createWorld(), null);
caller.player = { place: "ring", ring: 3, r: 720, angle: 1 };
caller.enemy.ring = 3;
caller.enemy.r = 720;
caller.enemy.angle = 1.35;
caller.stamina = 80;
caller.open = { 2: true, 3: true, 4: true };
update(caller, { ...stillInput(false), sprint: true, right: true }, 0.2, 8000);
assert.ok(caller.noise);
assert.equal(caller.noise.ring, 3);

function aimEnemy(sim) {
  const foe = worldPose(sim.enemy, sim.offsets);
  const quarry = worldPose(sim.player, sim.offsets);
  sim.enemy.facing = Math.atan2(quarry.y - foe.y, quarry.x - foe.x);
}

const strikeWorld = createWorld();
const strike = createSim(strikeWorld, null);
const strikeWalls = collectWalls(strikeWorld, offsetsForStep(0), strike.open);
let strikeSector = 0;
for (let sector = 0; sector < 16; sector++) {
  const center = (sector + 0.5) * SECTOR_ANGLE;
  strike.player = { place: "ring", ring: 1, r: 360, angle: center - 0.07 };
  strike.enemy.ring = 1;
  strike.enemy.r = 360;
  strike.enemy.angle = center + 0.07;
  strike.offsets = offsetsForStep(0);
  aimEnemy(strike);
  if (wardenSees(strike, strike.offsets, strikeWalls)) {
    strikeSector = sector;
    break;
  }
}
assert.ok(strikeSector >= 0);
const strikeCenter = (strikeSector + 0.5) * SECTOR_ANGLE;
strike.player = { place: "ring", ring: 1, r: 360, angle: strikeCenter - 0.07 };
strike.enemy.ring = 1;
strike.enemy.r = 360;
strike.enemy.angle = strikeCenter + 0.07;
strike.enemy.stunUntil = 0;
strike.enemy.strikeUntil = 0;
strike.enemy.strikeRecover = 0;
strike.offsets = offsetsForStep(0);
aimEnemy(strike);
update(strike, stillInput(false), 0.05, 9000);
assert.ok(strike.enemy.strikeUntil > 9000);
assert.match(strike.note, /strikes/);
update(strike, stillInput(false), 0.7, 9800);
assert.equal(strike.player.place, "glade");

const missed = createSim(createWorld(), null);
missed.player = { place: "ring", ring: 1, r: 220, angle: 1 };
missed.enemy.ring = 1;
missed.enemy.r = 220;
missed.enemy.angle = 3.2;
missed.offsets = offsetsForStep(0);
aimEnemy(missed);
missed.enemy.facing += Math.PI;
missed.enemy.strikeUntil = 5000;
missed.enemy.stunUntil = 0;
update(missed, stillInput(false), 0.016, 5000);
assert.equal(missed.player.place, "ring");
assert.equal(missed.enemy.strikeUntil, 0);
assert.match(missed.note, /misses/);

assert.equal(RELIC_LINES.length, 8);

const chestSim = createSim(createWorld(), null);
chestSim.player = { place: "glade", ring: 0, r: CHEST.r, angle: CHEST.angle };
assert.equal(nearChest(chestSim.player), true);
assert.equal(nearestPlot(chestSim.player), null);
chestSim.inventory.sap = 5;
chestSim.inventory.stone = 2;
chestSim.inventory.relics = 1;
update(chestSim, { ...stillInput(false), useEdge: true }, 0.016, 2000);
assert.equal(chestSim.chestOpen, true);
assert.equal(transferChest(chestSim, "sap", "in"), true);
assert.equal(chestSim.inventory.sap, 0);
assert.equal(chestSim.chest.sap, 5);
assert.equal(transferChest(chestSim, "relics", "in"), true);
chestSim.inventory.keys[2] = true;
assert.equal(transferChest(chestSim, "keys", "in"), false);
assert.equal(chestSim.inventory.keys[2], true);
assert.equal(transferChest(chestSim, "sap", "out"), true);
assert.equal(chestSim.inventory.sap, 5);
assert.equal(chestSim.chest.relics, 1);

const oilSim = createSim(createWorld(), null);
oilSim.buildings.workshop = 1;
oilSim.inventory.sap = 2;
tryCraft(oilSim, "oil", 0);
assert.equal(oilSim.inventory.oils, 1);
assert.equal(oilSim.inventory.sap, 0);
oilSim.player = { place: "ring", ring: 2, r: 500, angle: 1 };
oilSim.enemy.stunUntil = 1e15;
update(oilSim, { ...stillInput(false), oilEdge: true }, 0.016, 2000);
assert.equal(oilSim.inventory.oils, 0);
assert.ok(sightRange(oilSim) > oilSim.stats.viewDistance * 0.62);
assert.ok(oilSim.oilUntil > 2000);

const hearthPlot = PLOTS.find((plot) => plot.id === "hearth");
const hearthSim = createSim(createWorld(), null);
hearthSim.player = { place: "glade", ring: 0, r: hearthPlot.r, angle: hearthPlot.angle };
assert.equal(nearestPlot(hearthSim.player).id, "hearth");
hearthSim.inventory.sap = 2;
hearthSim.inventory.stone = 2;
assert.equal(tryBuild(hearthSim, 0), true);
assert.equal(hearthSim.buildings.hearth, 1);
assert.equal(nearHearth(hearthSim), true);
hearthSim.breath = 10;
hearthSim.enemy.stunUntil = 1e15;
update(hearthSim, stillInput(false), 0.5, 3000);
assert.ok(hearthSim.breath > 20);

const wedgeSim = createSim(createWorld(), null);
wedgeSim.buildings.workshop = 1;
wedgeSim.inventory.stone = 2;
tryCraft(wedgeSim, "wedge", 0);
assert.equal(wedgeSim.inventory.wedges, 1);
wedgeSim.open = { 2: true, 3: false, 4: false };
wedgeSim.player = {
  place: "ring",
  ring: 1,
  r: boundaryRadius(1) - 20,
  angle: (2 + 0.5) * SECTOR_ANGLE,
};
wedgeSim.enemy.stunUntil = 1e15;
update(wedgeSim, stillInput(false), 0.016, 1000);
assert.equal(wedgeSim.nearDoor?.open, true);
update(wedgeSim, { ...stillInput(false), wedgeEdge: true }, 0.016, 1100);
assert.equal(wedgeSim.inventory.wedges, 0);
assert.equal(wedgeSim.wedges.length, 1);
const heldR = wedgeSim.player.r;
update(wedgeSim, { ...stillInput(false), debugEdge: true }, 0.016, 1200);
assert.equal(wedgeSim.wedges.length, 1);
assert.ok(wedgeSim.player.r > boundaryRadius(1) - 40);
assert.ok(Math.abs(wedgeSim.player.r - heldR) < 8);
assert.equal(wedgeSim.nearDoor?.wedged, true);
const heldWalls = collectWalls(wedgeSim.world, wedgeSim.offsets, wedgeSim.open, wedgeSim.wedges, wedgeSim.step);
const openWalls = collectWalls(wedgeSim.world, wedgeSim.offsets, wedgeSim.open);
const ringEdge = boundaryRadius(1);
const wedge = wedgeSim.wedges[0];
const worldSector = (wedge.localSector + (wedgeSim.offsets[wedge.localRing] || 0)) % 16;
const [heldA0, heldA1] = sectorAngles(worldSector);
const sectorWall = (walls) => walls.some((wall) => (
  wall.type === "arc" && wall.r === ringEdge && Math.abs(wall.a0 - heldA0) < 1e-6 && Math.abs(wall.a1 - heldA1) < 1e-6
));
assert.equal(sectorWall(heldWalls), false);
if (sectorWall(openWalls)) assert.equal(sectorWall(heldWalls), false);
update(wedgeSim, { ...stillInput(false), debugEdge: true }, 0.016, 1300);
assert.equal(wedgeSim.wedges.length, 0);

const turnSim = createSim(createWorld(), null);
turnSim.enemy.stunUntil = 1e15;
turnSim.player = { place: "ring", ring: 1, r: 220, angle: 1 };
update(turnSim, stillInput(false), 0.016, 1000);
assert.equal(turnSim.turn, null);
assert.equal(turnSim.displayOffsets[1], 0);
const beforeTurnAngle = worldPose(turnSim.player, turnSim.displayOffsets).angle;

update(turnSim, { ...stillInput(false), debugEdge: true }, 0.016, 2000);
assert.equal(turnSim.turnEdge, true);
assert.ok(turnSim.turn);
assert.equal(turnSim.offsets[1], 1);
assert.equal(turnSim.offsets[2], 15);
assert.equal(turnSim.displayOffsets[1], 0);

update(turnSim, stillInput(false), 0.016, 2000 + TURN_DURATION_MS / 2);
assert.ok(turnSim.turning > 0.9);
assert.ok(Math.abs(turnSim.displayOffsets[1] - 0.5) < 1e-6);
assert.ok(Math.abs(turnSim.displayOffsets[2] - 15.5) < 1e-6);
const midTurnAngle = worldPose(turnSim.player, turnSim.displayOffsets).angle;
assert.ok(Math.abs((midTurnAngle - beforeTurnAngle) - SECTOR_ANGLE * 0.5) < 1e-5);

update(turnSim, stillInput(false), 0.016, 2000 + TURN_DURATION_MS + 10);
assert.equal(turnSim.turn, null);
assert.equal(turnSim.turning, 0);
assert.equal(turnSim.displayOffsets[1], 1);
assert.equal(turnSim.displayOffsets[2], 15);

update(turnSim, { ...stillInput(false), debugEdge: true }, 0.016, 6000);
update(turnSim, stillInput(false), 0.016, 6000 + TURN_DURATION_MS / 2);
const interrupted = turnSim.displayOffsets[1];
update(turnSim, { ...stillInput(false), debugEdge: true }, 0.016, 6000 + TURN_DURATION_MS / 2 + 16);
assert.ok(Math.abs(turnSim.displayOffsets[1] - interrupted) < 0.05);

console.log("build tests passed");
