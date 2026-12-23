// Polar maze: local ring coordinates, clock rotation, walls, and line of sight.

export const SECTORS = 16;
export const LAPS = 3;
export const RING_COUNT = 4;
export const LAP_DEPTH = 84;
export const SECTOR_ANGLE = (Math.PI * 2) / SECTORS;
export const GATE_ANGLE = -Math.PI / 2;
export const BASE_ANGLE = GATE_ANGLE - SECTOR_ANGLE / 2;
export const PERIOD_MS = 5 * 60 * 1000;
export const PLAYER_RADIUS = 10;
export const ENEMY_RADIUS = 11;

export const RING1_PATTERN = [1, 1, -1, 1, -1, -1];
export const RING2_PATTERN = [-1, 1, -1, -1, 1, 1];
export const RING3_PATTERN = [1, -1, 1, 1, -1, -1];
export const RING4_PATTERN = [-1, -1, 1, -1, 1, 1];
export const RING_PATTERNS = [null, RING1_PATTERN, RING2_PATTERN, RING3_PATTERN, RING4_PATTERN];

export const R = {
  glade: 150,
};

export function ringThickness() {
  return LAPS * LAP_DEPTH;
}

export function boundaryRadius(innerRing) {
  return R.glade + innerRing * ringThickness();
}

export function outerRadius() {
  return R.glade + RING_COUNT * ringThickness();
}

const DEFAULT_SEED = 0x4d415a45;

export function ringOffset(pattern, step, sectorCount) {
  const cycle = pattern.reduce((sum, dir) => sum + dir, 0);
  const cycles = Math.floor(step / pattern.length);
  let offset = cycles * cycle;
  for (let i = 0; i < step % pattern.length; i++) offset += pattern[i];
  return ((offset % sectorCount) + sectorCount) % sectorCount;
}

export function offsetsForStep(step) {
  const offsets = {};
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    offsets[ring] = ringOffset(RING_PATTERNS[ring], step, SECTORS);
  }
  return offsets;
}

export function emptyOpen(value = false) {
  const open = {};
  for (let ring = 2; ring <= RING_COUNT; ring++) open[ring] = value === true;
  return open;
}

export function asOpen(open) {
  if (open === true) return emptyOpen(true);
  const flags = emptyOpen(false);
  if (!open || typeof open !== "object") return flags;
  for (let ring = 2; ring <= RING_COUNT; ring++) flags[ring] = Boolean(open[ring]);
  return flags;
}

export function clockStep(now, debugSteps = 0) {
  return Math.floor(now / PERIOD_MS) + debugSteps;
}

export function msUntilTurn(now) {
  const into = now % PERIOD_MS;
  return into === 0 ? PERIOD_MS : PERIOD_MS - into;
}

export function mod(n, m) {
  return ((n % m) + m) % m;
}

export function shortestSectorDelta(from, to) {
  let d = mod(to - from, SECTORS);
  if (d > SECTORS / 2) d -= SECTORS;
  return d;
}

export function normAngle(a) {
  const t = Math.PI * 2;
  let x = a % t;
  if (x < 0) x += t;
  return x;
}

/** Smallest signed clockwise delta from `from` to `to`, in (-π, π]. */
export function angDiff(from, to) {
  let d = normAngle(to - from);
  if (d > Math.PI) d -= Math.PI * 2;
  return d;
}

/** True when `angle` lies on the clockwise sweep from a0 to a1. */
export function angleInArc(angle, a0, a1) {
  const span = normAngle(a1 - a0);
  const d = normAngle(angle - a0);
  return d <= span + 1e-4;
}

export function polarToXY(r, angle) {
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
}

export function sectorAngles(worldSector) {
  const center = GATE_ANGLE + worldSector * SECTOR_ANGLE;
  return [center - SECTOR_ANGLE / 2, center + SECTOR_ANGLE / 2];
}

export function localToWorldAngle(localAngle, offset) {
  return BASE_ANGLE + localAngle + offset * SECTOR_ANGLE;
}

export function worldToLocalAngle(worldAngle, offset) {
  return normAngle(worldAngle - BASE_ANGLE - offset * SECTOR_ANGLE);
}

export function lapRadii(ring, lap) {
  const start = R.glade + (ring - 1) * ringThickness();
  const clamped = Math.max(0, Math.min(LAPS - 1, lap));
  return { inner: start + clamped * LAP_DEPTH, outer: start + (clamped + 1) * LAP_DEPTH };
}

export function lapFromRadius(ring, r) {
  const start = R.glade + (ring - 1) * ringThickness();
  const lap = Math.floor((r - start) / LAP_DEPTH);
  return Math.max(0, Math.min(LAPS - 1, lap));
}

export function ringFromRadius(r) {
  if (r < R.glade) return 0;
  const ring = Math.floor((r - R.glade) / ringThickness()) + 1;
  return Math.max(1, Math.min(RING_COUNT, ring));
}

export function sectorFromLocalAngle(localAngle) {
  return Math.floor(normAngle(localAngle) / SECTOR_ANGLE) % SECTORS;
}

export function cellId(ring, lap, sector) {
  return `r${ring}-${lap}-${sector}`;
}

export function contentId(ring, lap, sector) {
  return `${ring}-${lap}-${sector}`;
}

export function parseCellId(id) {
  const [ring, lap, sector] = id.slice(1).split("-").map(Number);
  return { ring, lap, sector };
}

export function getCell(world, ring, lap, sector) {
  return world.cells[ring][lap * SECTORS + mod(sector, SECTORS)];
}

export function cellCenter(ring, lap, sector, offset) {
  const { inner, outer } = lapRadii(ring, lap);
  const r = (inner + outer) / 2;
  const local = (sector + 0.5) * SECTOR_ANGLE;
  const angle = localToWorldAngle(local, offset);
  return { ...polarToXY(r, angle), r, angle };
}

export function doorAt(worldSector, offsets, innerRing = 1) {
  const s1 = mod(worldSector - (offsets[innerRing] || 0), SECTORS);
  const s2 = mod(worldSector - (offsets[innerRing + 1] || 0), SECTORS);
  return s1 % 2 === 0 && s2 % 2 === 0;
}

export function wedgeWorldSector(wedge, offsets) {
  return mod((wedge.localSector || 0) + (offsets[wedge.localRing] || 0), SECTORS);
}

export function wedgeHolds(wedges, offsets, innerRing, worldSector, step) {
  if (!Array.isArray(wedges)) return false;
  return wedges.some((wedge) => (
    wedge
    && wedge.innerRing === innerRing
    && (wedge.untilStep == null || step == null || step <= wedge.untilStep)
    && wedgeWorldSector(wedge, offsets) === worldSector
  ));
}

export function passageOpen(worldSector, offsets, innerRing, wedges, step) {
  return doorAt(worldSector, offsets, innerRing) || wedgeHolds(wedges, offsets, innerRing, worldSector, step);
}

export function someDoorAligned(offsets, innerRing = 1) {
  for (let ws = 0; ws < SECTORS; ws++) {
    if (doorAt(ws, offsets, innerRing)) return true;
  }
  return false;
}

export function worldPose(player, offsets) {
  if (player.place === "glade") {
    const p = polarToXY(player.r, player.angle);
    return { x: p.x, y: p.y, r: player.r, angle: player.angle };
  }
  const angle = localToWorldAngle(player.angle, offsets[player.ring]);
  const p = polarToXY(player.r, angle);
  return { x: p.x, y: p.y, r: player.r, angle };
}

export function poseFromCartesian(x, y, offsets) {
  const r = Math.hypot(x, y);
  const worldAngle = r < 0.001 ? GATE_ANGLE : Math.atan2(y, x);
  if (r < R.glade) {
    return { place: "glade", ring: 0, r, angle: worldAngle };
  }
  const ring = ringFromRadius(r);
  const limit = ring === RING_COUNT ? outerRadius() - PLAYER_RADIUS - 1 : r;
  return {
    place: "ring",
    ring,
    r: Math.min(r, limit),
    angle: worldToLocalAngle(worldAngle, offsets[ring] || 0),
  };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function localId(lap, sector) {
  return `${lap}-${sector}`;
}

function neighborDirs(cell) {
  const out = [
    { lap: cell.lap, sector: mod(cell.sector + 1, SECTORS), dir: "cw" },
    { lap: cell.lap, sector: mod(cell.sector - 1, SECTORS), dir: "ccw" },
  ];
  if (cell.lap + 1 < LAPS) out.push({ lap: cell.lap + 1, sector: cell.sector, dir: "out" });
  if (cell.lap - 1 >= 0) out.push({ lap: cell.lap - 1, sector: cell.sector, dir: "in" });
  return out;
}

function cellAt(cells, lap, sector) {
  return cells[lap * SECTORS + mod(sector, SECTORS)];
}

function carve(cells, from, to) {
  const a = cellAt(cells, from.lap, from.sector);
  const b = cellAt(cells, to.lap, to.sector);
  if (to.dir === "cw") {
    a.walls.cw = false;
    b.walls.ccw = false;
  } else if (to.dir === "ccw") {
    a.walls.ccw = false;
    b.walls.cw = false;
  } else if (to.dir === "out") {
    a.walls.outer = false;
    b.walls.inner = false;
  } else if (to.dir === "in") {
    a.walls.inner = false;
    b.walls.outer = false;
  }
}

function generateRing(rand) {
  const cells = [];
  for (let lap = 0; lap < LAPS; lap++) {
    for (let sector = 0; sector < SECTORS; sector++) {
      cells.push({
        lap,
        sector,
        walls: { inner: true, outer: true, cw: true, ccw: true },
        room: false,
        sap: 0,
        stone: 0,
        relic: false,
        line: 0,
        key: false,
        exit: false,
        hazard: null,
      });
    }
  }
  const visited = new Set(["0-0"]);
  const stack = [{ lap: 0, sector: 0 }];
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = neighborDirs(cur).filter((n) => !visited.has(localId(n.lap, n.sector)));
    if (!options.length) {
      stack.pop();
      continue;
    }
    const next = options[Math.floor(rand() * options.length)];
    carve(cells, cur, next);
    visited.add(localId(next.lap, next.sector));
    stack.push({ lap: next.lap, sector: next.sector });
  }
  return cells;
}

function link(adj, a, b) {
  const left = adj.get(a);
  const right = adj.get(b);
  if (!left.includes(b)) left.push(b);
  if (!right.includes(a)) right.push(a);
}

function buildLocalAdj(cells) {
  const adj = new Map();
  for (const cell of cells) adj.set(localId(cell.lap, cell.sector), []);
  for (const cell of cells) {
    const id = localId(cell.lap, cell.sector);
    if (!cell.walls.cw) link(adj, id, localId(cell.lap, mod(cell.sector + 1, SECTORS)));
    if (cell.lap < LAPS - 1 && !cell.walls.outer) link(adj, id, localId(cell.lap + 1, cell.sector));
  }
  return adj;
}

function bfsAll(adj, start) {
  const dist = new Map([[start, 0]]);
  const prev = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    for (const next of adj.get(current) || []) {
      if (dist.has(next)) continue;
      dist.set(next, dist.get(current) + 1);
      prev.set(next, current);
      queue.push(next);
    }
  }
  return { dist, prev };
}

function widen(cells, rand, count) {
  for (let i = 0; i < count; i++) {
    const lap = rand() < 0.45 ? 0 : 1;
    const sector = Math.floor(rand() * SECTORS);
    const cell = cellAt(cells, lap, sector);
    const dirs = neighborDirs(cell);
    const dir = dirs[Math.floor(rand() * dirs.length)];
    carve(cells, cell, dir);
    cell.room = true;
    cellAt(cells, dir.lap, dir.sector).room = true;
  }
}

function farthestRoom(cells, lap) {
  const adj = buildLocalAdj(cells);
  const { dist } = bfsAll(adj, "0-0");
  let best = null;
  let bestScore = -1;
  for (const cell of cells) {
    if (lap != null && cell.lap !== lap) continue;
    const score = (dist.get(localId(cell.lap, cell.sector)) ?? 0) + (cell.room ? 3 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

function placeLoot(rings, rand) {
  const cells = rings.flat();
  const rooms = cells.filter((cell) => cell.room && !cell.key && !cell.exit);
  const relicPool = rooms.length >= 8 ? rooms.slice() : cells.filter((cell) => !cell.key && !cell.exit);
  let relics = 0;
  while (relics < 8 && relicPool.length) {
    const index = Math.floor(rand() * relicPool.length);
    const cell = relicPool.splice(index, 1)[0];
    if (cell.relic) continue;
    cell.relic = true;
    cell.line = relics;
    relics += 1;
  }
  const plain = cells.filter((cell) => !cell.key && !cell.exit && !cell.relic);
  scatterUntil(plain, rand, "sap", 40);
  scatterUntil(plain, rand, "stone", 40);
  placeHazards(cells, rand);
}

function placeHazards(cells, rand) {
  const open = cells.filter((cell) => !cell.key && !cell.exit);
  const rooms = open.filter((cell) => cell.room && !cell.relic);
  const halls = open.filter((cell) => !cell.room);
  const give = (pool, kind, count) => {
    const copy = pool.filter((cell) => !cell.hazard);
    let placed = 0;
    while (placed < count && copy.length) {
      const index = Math.floor(rand() * copy.length);
      copy.splice(index, 1)[0].hazard = kind;
      placed += 1;
    }
  };
  give(rooms, "snare", 4);
  give(halls, "snare", 5);
  give(rooms, "alarm", 3);
  give(halls, "alarm", 4);
}

function scatterUntil(cells, rand, field, target) {
  const pool = cells.slice();
  let total = 0;
  while (total < target && pool.length) {
    const index = Math.floor(rand() * pool.length);
    const cell = pool.splice(index, 1)[0];
    const amount = 1 + Math.floor(rand() * 2);
    cell[field] = amount;
    total += amount;
  }
}

export function lootTotals(world) {
  const totals = { sap: 0, stone: 0, relics: 0 };
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of world.cells[ring]) {
      totals.sap += cell.sap;
      totals.stone += cell.stone;
      if (cell.relic) totals.relics += 1;
    }
  }
  return totals;
}

function scatter(cells, rand, field, count) {
  const pool = cells.slice();
  for (let i = 0; i < count && pool.length; i++) {
    const index = Math.floor(rand() * pool.length);
    const cell = pool.splice(index, 1)[0];
    cell[field] = 1 + Math.floor(rand() * 2);
  }
}

function makePatrol(cells) {
  const adj = buildLocalAdj(cells);
  const fromStart = bfsAll(adj, "0-0");
  let far = "0-0";
  for (const [id, distance] of fromStart.dist) {
    if (distance > (fromStart.dist.get(far) ?? 0)) far = id;
  }
  const across = bfsAll(adj, far);
  let other = far;
  for (const [id, distance] of across.dist) {
    if (distance > (across.dist.get(other) ?? 0)) other = id;
  }
  const ids = [];
  const guard = new Set();
  let cursor = other;
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    ids.push(cursor);
    cursor = across.prev.get(cursor);
  }
  ids.reverse();
  if (ids.length < 2) ids.push(ids[0]);
  return ids.map((id) => {
    const [lap, sector] = id.split("-").map(Number);
    return { lap, sector };
  });
}

export function createWorld(seed = DEFAULT_SEED) {
  const rand = mulberry32(seed);
  const cells = {};
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    cells[ring] = generateRing(rand);
    widen(cells[ring], rand, 4);
  }
  const keys = [];
  for (let ring = 1; ring < RING_COUNT; ring++) {
    const keyCell = farthestRoom(cells[ring], null);
    keyCell.key = true;
    keyCell.keyFor = ring + 1;
    keyCell.room = true;
    keys.push({ ring, lap: keyCell.lap, sector: keyCell.sector, opens: ring + 1 });
  }
  const exitCell = farthestRoom(cells[RING_COUNT], LAPS - 1);
  exitCell.exit = true;
  exitCell.room = true;
  exitCell.key = false;
  placeLoot(Object.values(cells), rand);
  return {
    seed,
    cells,
    keys,
    key: keys[0],
    exit: { ring: RING_COUNT, lap: exitCell.lap, sector: exitCell.sector },
    patrol: makePatrol(cells[1]),
  };
}

export function applySprung(world, ids) {
  for (const id of ids || []) {
    const [ring, lap, sector] = String(id).split("-").map(Number);
    if (ring < 1 || ring > RING_COUNT) continue;
    const cell = getCell(world, ring, lap, sector);
    if (cell) cell.hazardSprung = true;
  }
}

export function applyCollected(world, ids) {
  for (const id of ids || []) {
    const [ring, lap, sector] = String(id).split("-").map(Number);
    if (ring < 1 || ring > RING_COUNT) continue;
    const cell = getCell(world, ring, lap, sector);
    if (!cell) continue;
    cell.sap = 0;
    cell.stone = 0;
    cell.relic = false;
    cell.key = false;
  }
}

export function collectWalls(world, offsets, open, wedges, step) {
  const flags = asOpen(open);
  const walls = [];
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    const offset = offsets[ring] || 0;
    for (const cell of world.cells[ring]) {
      const worldSector = mod(cell.sector + offset, SECTORS);
      const [a0, a1] = sectorAngles(worldSector);
      const { inner, outer } = lapRadii(ring, cell.lap);
      if (cell.walls.cw) {
        walls.push({ type: "radial", angle: a1, r0: inner, r1: outer, kind: "wall" });
      }
      if (cell.lap < LAPS - 1 && cell.walls.outer) {
        walls.push({ type: "arc", r: outer, a0, a1, kind: "wall" });
      }
      if (ring === 1 && cell.lap === 0 && cell.walls.inner && Math.abs(worldSector) > 1e-6 && Math.abs(worldSector - SECTORS) > 1e-6) {
        walls.push({ type: "arc", r: R.glade, a0, a1, kind: "wall" });
      }
      if (ring === RING_COUNT && cell.lap === LAPS - 1 && cell.walls.outer) {
        walls.push({
          type: "arc",
          r: outerRadius(),
          a0,
          a1,
          kind: cell.exit ? "exit" : "wall",
        });
      }
    }
  }
  for (let innerRing = 1; innerRing < RING_COUNT; innerRing++) {
    for (let worldSector = 0; worldSector < SECTORS; worldSector++) {
      const [a0, a1] = sectorAngles(worldSector);
      const isDoor = doorAt(worldSector, offsets, innerRing);
      const held = wedgeHolds(wedges, offsets, innerRing, worldSector, step);
      if ((isDoor || held) && flags[innerRing + 1]) continue;
      walls.push({
        type: "arc",
        r: boundaryRadius(innerRing),
        a0,
        a1,
        kind: isDoor || held ? "door" : "wall",
      });
    }
  }
  return walls;
}

function addEdge(adj, a, b) {
  if (!adj.has(a)) adj.set(a, []);
  if (!adj.has(b)) adj.set(b, []);
  if (!adj.get(a).includes(b)) adj.get(a).push(b);
  if (!adj.get(b).includes(a)) adj.get(b).push(a);
}

export function buildGraph(world, offsets, open, wedges, step) {
  const flags = asOpen(open);
  const adj = new Map();
  adj.set("glade", []);
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of world.cells[ring]) {
      adj.set(cellId(ring, cell.lap, cell.sector), []);
    }
  }
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of world.cells[ring]) {
      const id = cellId(ring, cell.lap, cell.sector);
      if (!cell.walls.cw) {
        addEdge(adj, id, cellId(ring, cell.lap, mod(cell.sector + 1, SECTORS)));
      }
      if (cell.lap < LAPS - 1 && !cell.walls.outer) {
        addEdge(adj, id, cellId(ring, cell.lap + 1, cell.sector));
      }
    }
  }
  const gate = world.cells[1].find((cell) => mod(cell.sector + offsets[1], SECTORS) === 0 && cell.lap === 0);
  if (gate) addEdge(adj, "glade", cellId(1, 0, gate.sector));
  for (let innerRing = 1; innerRing < RING_COUNT; innerRing++) {
    if (!flags[innerRing + 1]) continue;
    for (let worldSector = 0; worldSector < SECTORS; worldSector++) {
      if (!passageOpen(worldSector, offsets, innerRing, wedges, step)) continue;
      const innerSector = mod(worldSector - offsets[innerRing], SECTORS);
      const outerSector = mod(worldSector - offsets[innerRing + 1], SECTORS);
      addEdge(adj, cellId(innerRing, LAPS - 1, innerSector), cellId(innerRing + 1, 0, outerSector));
    }
  }
  return adj;
}

export function bfsPath(adj, start, goal) {
  if (!adj.has(start)) return null;
  if (start === goal) return [start];
  const prev = new Map([[start, null]]);
  const queue = [start];
  while (queue.length) {
    const current = queue.shift();
    if (current === goal) break;
    for (const next of adj.get(current) || []) {
      if (prev.has(next)) continue;
      prev.set(next, current);
      queue.push(next);
    }
  }
  if (!prev.has(goal)) return null;
  const path = [];
  for (let node = goal; node; node = prev.get(node)) path.push(node);
  path.reverse();
  return path;
}

export function reachableIds(world, offsets, unlocked, wedges, step) {
  const adj = buildGraph(world, offsets, unlocked, wedges, step);
  const seen = new Set(["glade"]);
  const queue = ["glade"];
  while (queue.length) {
    const current = queue.shift();
    for (const next of adj.get(current) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export function countReachable(world, offsets, unlocked, ring) {
  const seen = reachableIds(world, offsets, unlocked);
  let count = 0;
  for (let lap = 0; lap < LAPS; lap++) {
    for (let sector = 0; sector < SECTORS; sector++) {
      if (seen.has(cellId(ring, lap, sector))) count += 1;
    }
  }
  return count;
}

function closestOnRadial(x, y, wall) {
  const c = Math.cos(wall.angle);
  const s = Math.sin(wall.angle);
  const proj = x * c + y * s;
  const r = Math.max(wall.r0, Math.min(wall.r1, proj));
  return {
    x: c * r,
    y: s * r,
    endpoint: proj < wall.r0 - 1e-6 || proj > wall.r1 + 1e-6,
  };
}

function closestOnArc(x, y, wall) {
  const r = Math.hypot(x, y);
  const angle = Math.atan2(y, x);
  if (r > 1e-4 && angleInArc(angle, wall.a0, wall.a1)) {
    return { x: Math.cos(angle) * wall.r, y: Math.sin(angle) * wall.r, endpoint: false };
  }
  const p0 = polarToXY(wall.r, wall.a0);
  const p1 = polarToXY(wall.r, wall.a1);
  const d0 = (x - p0.x) ** 2 + (y - p0.y) ** 2;
  const d1 = (x - p1.x) ** 2 + (y - p1.y) ** 2;
  return d0 <= d1 ? { x: p0.x, y: p0.y, endpoint: true } : { x: p1.x, y: p1.y, endpoint: true };
}

function closestOnWall(x, y, wall) {
  return wall.type === "arc" ? closestOnArc(x, y, wall) : closestOnRadial(x, y, wall);
}

function radialSide(x, y, wall) {
  const side = Math.cos(wall.angle) * y - Math.sin(wall.angle) * x;
  return Math.sign(side) || 1;
}

function crossedRadial(prevX, prevY, x, y, wall) {
  const before = radialSide(prevX, prevY, wall);
  const after = radialSide(x, y, wall);
  if (before === after) return false;
  const dx = x - prevX;
  const dy = y - prevY;
  const denom = Math.cos(wall.angle) * dy - Math.sin(wall.angle) * dx;
  if (Math.abs(denom) < 1e-8) return false;
  const t = (Math.sin(wall.angle) * prevX - Math.cos(wall.angle) * prevY) / denom;
  if (t < 0 || t > 1) return false;
  const hx = prevX + dx * t;
  const hy = prevY + dy * t;
  const proj = hx * Math.cos(wall.angle) + hy * Math.sin(wall.angle);
  return proj >= wall.r0 - 0.01 && proj <= wall.r1 + 0.01;
}

function crossedArc(prevX, prevY, x, y, wall) {
  const prevR = Math.hypot(prevX, prevY);
  const nextR = Math.hypot(x, y);
  if ((prevR - wall.r) * (nextR - wall.r) > 0) return false;
  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = prevX + (x - prevX) * t;
    const py = prevY + (y - prevY) * t;
    const r = Math.hypot(px, py);
    if ((prevR - wall.r) * (r - wall.r) > 0) continue;
    const angle = Math.atan2(py, px);
    return angleInArc(angle, wall.a0, wall.a1);
  }
  return false;
}

function keepSide(prevX, prevY, x, y, radius, wall) {
  if (wall.type === "radial") {
    if (!crossedRadial(prevX, prevY, x, y, wall)) return { x, y };
    const side = radialSide(prevX, prevY, wall);
    const nx = -Math.sin(wall.angle) * side;
    const ny = Math.cos(wall.angle) * side;
    const closest = closestOnRadial(x, y, wall);
    return { x: closest.x + nx * radius, y: closest.y + ny * radius };
  }
  if (!crossedArc(prevX, prevY, x, y, wall)) return { x, y };
  const prevR = Math.hypot(prevX, prevY);
  const side = prevR <= wall.r ? -1 : 1;
  const angle = Math.atan2(prevY, prevX);
  const held = wall.r + side * radius;
  return polarToXY(Math.max(held, 0.01), angle);
}

function pushOut(x, y, radius, walls, prevX, prevY) {
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const wall of walls) {
      const closest = closestOnWall(x, y, wall);
      let dx = x - closest.x;
      let dy = y - closest.y;
      let dist = Math.hypot(dx, dy);
      if (dist >= radius - 1e-4) continue;
      if (dist < 1e-5) {
        const fromPrev = closestOnWall(prevX, prevY, wall);
        dx = prevX - fromPrev.x;
        dy = prevY - fromPrev.y;
        dist = Math.hypot(dx, dy);
        if (dist < 1e-5) {
          if (wall.type === "radial") {
            const side = radialSide(prevX, prevY, wall);
            dx = -Math.sin(wall.angle) * side;
            dy = Math.cos(wall.angle) * side;
          } else {
            const side = Math.hypot(prevX, prevY) <= wall.r ? -1 : 1;
            const angle = Math.atan2(y, x) || Math.atan2(prevY, prevX);
            dx = Math.cos(angle) * side;
            dy = Math.sin(angle) * side;
          }
          dist = 1;
        }
      }
      const push = (radius - Math.min(dist, radius)) / dist;
      x += dx * push;
      y += dy * push;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
}

function slideOnce(x, y, dx, dy, radius, walls) {
  let nx = x + dx;
  let ny = y + dy;
  for (const wall of walls) {
    const kept = keepSide(x, y, nx, ny, radius, wall);
    nx = kept.x;
    ny = kept.y;
  }
  return pushOut(nx, ny, radius, walls, x, y);
}

export function slidePosition(x, y, dx, dy, radius, walls) {
  const distance = Math.hypot(dx, dy);
  if (distance === 0) return { x, y };
  const steps = Math.max(1, Math.ceil(distance / 2.5));
  let cx = x;
  let cy = y;
  for (let i = 0; i < steps; i++) {
    const next = slideOnce(cx, cy, dx / steps, dy / steps, radius, walls);
    cx = next.x;
    cy = next.y;
  }
  return { x: cx, y: cy };
}

function raySegment(px, py, dx, dy, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const denom = dx * vy - dy * vx;
  if (Math.abs(denom) < 1e-8) return null;
  const t = ((x1 - px) * vy - (y1 - py) * vx) / denom;
  const u = ((x1 - px) * dy - (y1 - py) * dx) / denom;
  if (t > 0.01 && u >= 0 && u <= 1) return t;
  return null;
}

function rayArc(px, py, dx, dy, wall) {
  const b = px * dx + py * dy;
  const c = px * px + py * py - wall.r * wall.r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  let best = null;
  for (const t of [-b - root, -b + root]) {
    if (t <= 0.01) continue;
    const hitAngle = Math.atan2(py + t * dy, px + t * dx);
    if (!angleInArc(hitAngle, wall.a0, wall.a1)) continue;
    if (best == null || t < best) best = t;
  }
  return best;
}

export function castRay(x, y, dx, dy, maxDist, walls) {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  let best = maxDist;
  for (const wall of walls) {
    let t = null;
    if (wall.type === "arc") {
      t = rayArc(x, y, ux, uy, wall);
    } else {
      const a = polarToXY(wall.r0, wall.angle);
      const b = polarToXY(wall.r1, wall.angle);
      t = raySegment(x, y, ux, uy, a.x, a.y, b.x, b.y);
    }
    if (t != null && t < best) best = t;
  }
  return { x: x + ux * best, y: y + uy * best, t: best };
}

export function clearLine(x, y, tx, ty, walls) {
  const dx = tx - x;
  const dy = ty - y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.001) return true;
  const hit = castRay(x, y, dx, dy, distance, walls);
  return hit.t >= distance - 1.25;
}
