import assert from "node:assert/strict";
import {
  GATE_ANGLE,
  PLAYER_RADIUS,
  R,
  LAPS,
  RING1_PATTERN,
  RING2_PATTERN,
  RING3_PATTERN,
  RING4_PATTERN,
  RING_COUNT,
  SECTOR_ANGLE,
  SECTORS,
  angDiff,
  collectWalls,
  countReachable,
  createWorld,
  lootTotals,
  doorAt,
  localToWorldAngle,
  offsetsForStep,
  polarToXY,
  ringOffset,
  slidePosition,
  someDoorAligned,
  worldPose,
  worldToLocalAngle,
} from "../js/world.js";

function naiveOffset(pattern, step, sectorCount) {
  let offset = 0;
  for (let i = 0; i < step; i++) offset += pattern[i % pattern.length];
  return ((offset % sectorCount) + sectorCount) % sectorCount;
}

const sample = [1, 1, -1];
assert.equal(ringOffset(sample, 0, 16), 0);
assert.equal(ringOffset(sample, 1, 16), 1);
assert.equal(ringOffset(sample, 2, 16), 2);
assert.equal(ringOffset(sample, 3, 16), 1);
assert.equal(ringOffset(sample, 4, 16), 2);

for (const pattern of [sample, RING1_PATTERN, RING2_PATTERN, RING3_PATTERN, RING4_PATTERN]) {
  for (const step of [0, 1, 5, 17, 100, 10000, 250000]) {
    assert.equal(ringOffset(pattern, step, SECTORS), naiveOffset(pattern, step, SECTORS), `${pattern} @ ${step}`);
  }
}

for (const offset of [0, 1, 7, 15]) {
  for (const local of [0, 0.2, 1.7, 4.5, 6]) {
    const worldAngle = localToWorldAngle(local, offset);
    const back = worldToLocalAngle(worldAngle, offset);
    assert.ok(Math.abs(angDiff(local, back)) < 1e-6, `round trip ${local} off ${offset}`);
  }
}

const rider = { place: "ring", ring: 1, r: 200, angle: 1 };
const before = worldPose(rider, { 1: 0, 2: 0 }).angle;
const after = worldPose(rider, { 1: 1, 2: 0 }).angle;
assert.ok(Math.abs(angDiff(before + SECTOR_ANGLE, after)) < 1e-6, "player rides the ring");

const worldA = createWorld();
const worldB = createWorld();
assert.deepEqual(worldA.key, worldB.key);
assert.deepEqual(worldA.exit, worldB.exit);
assert.equal(worldA.exit.lap, LAPS - 1);
assert.equal(worldA.exit.ring, RING_COUNT);
assert.equal(worldA.keys.length, RING_COUNT - 1);
assert.notDeepEqual(createWorld(1).keys, createWorld(2).keys);
let hazards = 0;
for (let ring = 1; ring <= RING_COUNT; ring++) {
  for (const cell of worldA.cells[ring]) if (cell.hazard) hazards += 1;
}
assert.ok(hazards >= 12, `hazards ${hazards}`);
assert.ok(worldA.patrol.length >= 2);
const cells = SECTORS * LAPS;
const loot = lootTotals(worldA);
assert.ok(loot.sap >= 40, `sap ${loot.sap}`);
assert.ok(loot.stone >= 40, `stone ${loot.stone}`);
assert.ok(loot.relics >= 8, `relics ${loot.relics}`);
let deadEnds = 0;
for (let ring = 1; ring <= RING_COUNT; ring++) {
  for (const cell of worldA.cells[ring]) {
    let degree = 0;
    if (!cell.walls.cw) degree += 1;
    if (!cell.walls.ccw) degree += 1;
    if (cell.lap < LAPS - 1 && !cell.walls.outer) degree += 1;
    if (cell.lap > 0 && !cell.walls.inner) degree += 1;
    if (degree <= 1) deadEnds += 1;
  }
}
assert.ok(deadEnds >= 12, `dead ends ${deadEnds}`);

for (let step = 0; step < 48; step++) {
  const offsets = offsetsForStep(step);
  const open2 = { 2: true, 3: false, 4: false };
  const openAll = { 2: true, 3: true, 4: true };
  assert.equal(countReachable(worldA, offsets, false, 1), cells, `ring 1 step ${step}`);
  assert.equal(countReachable(worldA, offsets, false, 2), 0, `ring 2 locked step ${step}`);
  assert.equal(countReachable(worldA, offsets, open2, 2), cells, `ring 2 open step ${step}`);
  assert.equal(countReachable(worldA, offsets, open2, 3), 0, `ring 3 still locked step ${step}`);
  assert.equal(countReachable(worldA, offsets, openAll, 4), cells, `ring 4 open step ${step}`);
  for (let inner = 1; inner < RING_COUNT; inner++) {
    assert.ok(someDoorAligned(offsets, inner), `door ${inner} step ${step}`);
  }
}

const offsets = offsetsForStep(0);
const walls = collectWalls(worldA, offsets, false);
const outwardNorth = polarToXY(1, GATE_ANGLE);
const gateStart = polarToXY(R.glade - 10, GATE_ANGLE);
const throughGate = slidePosition(
  gateStart.x,
  gateStart.y,
  outwardNorth.x * 40,
  outwardNorth.y * 40,
  PLAYER_RADIUS,
  walls,
);
assert.ok(Math.hypot(throughGate.x, throughGate.y) > R.glade, "the gate lets you into the maze");

const outwardEast = polarToXY(1, 0);
const eastStart = polarToXY(R.glade - 10, 0);
const blocked = slidePosition(
  eastStart.x,
  eastStart.y,
  outwardEast.x * 40,
  outwardEast.y * 40,
  PLAYER_RADIUS,
  walls,
);
assert.ok(Math.hypot(blocked.x, blocked.y) < R.glade, "a solid glade wall holds");

console.log("world tests passed");
