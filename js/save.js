const SAVE_KEY = "glade-maze-save";
const BEST_KEY = "glade-maze-best";

export function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || (data.v !== 1 && data.v !== 2 && data.v !== 3 && data.v !== 4)) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveGame(sim) {
  const data = {
    v: 4,
    seed: sim.world.seed,
    inventory: sim.inventory,
    buildings: sim.buildings,
    traps: sim.traps,
    wedges: (sim.wedges || []).map((wedge) => ({
      innerRing: wedge.innerRing,
      localRing: wedge.localRing,
      localSector: wedge.localSector,
      turnsLeft: Math.max(0, wedge.untilStep - sim.step),
    })),
    open: sim.open,
    elapsed: sim.elapsed,
    stamina: sim.stamina,
    breath: sim.breath,
    sprung: [...sim.sprung],
    exitDiscovered: sim.exitDiscovered,
    won: sim.won,
    player: sim.player,
    bags: sim.bags,
    seen: [...sim.seen],
    picked: [...sim.picked],
    journal: sim.journal,
    chest: sim.chest,
    falls: sim.falls,
    enemy: {
      ring: sim.enemy.ring,
      r: sim.enemy.r,
      angle: sim.enemy.angle,
      facing: sim.enemy.facing,
      target: sim.enemy.target,
    },
    stats: sim.stats,
    bagSeq: sim.bagSeq,
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(data));
}

export function clearSave() {
  localStorage.removeItem(SAVE_KEY);
}

export function saveNewRun(seed) {
  const numeric = Number(seed);
  const next = Number.isInteger(numeric) && numeric >= 1 && numeric <= 0x7ffffffe
    ? numeric
    : (Math.floor(Math.random() * 0x7ffffffe) + 1) >>> 0;
  const data = {
    v: 4,
    seed: next,
    inventory: { sap: 0, stone: 0, relics: 0, hasExitKey: false, traps: 0, lures: 0, oils: 0, wedges: 0, keys: { 2: false, 3: false, 4: false } },
    journal: [],
    chest: { sap: 0, stone: 0, relics: 0 },
    falls: 0,
    buildings: { workshop: 0, lantern: 0, trail: 0, map: 0, hearth: 0 },
    traps: [],
    wedges: [],
    open: { 2: false, 3: false, 4: false },
    exitDiscovered: false,
    won: false,
    elapsed: 0,
    stamina: 100,
    breath: 100,
    sprung: [],
    player: null,
    bags: [],
    seen: [],
    picked: [],
    enemy: null,
    bagSeq: 1,
  };
  localStorage.setItem(SAVE_KEY, JSON.stringify(data));
}

function readBests() {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return { seeds: {} };
    if (/^\d+$/.test(raw)) return { seeds: {}, legacy: Number(raw) };
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return { seeds: {} };
    data.seeds = data.seeds && typeof data.seeds === "object" ? data.seeds : {};
    return data;
  } catch {
    return { seeds: {} };
  }
}

export function loadBest(seed) {
  const value = Number(readBests().seeds?.[String(seed)]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function considerBest(seed, ms) {
  const data = readBests();
  const key = String(seed);
  const prev = Number(data.seeds[key]);
  if (!Number.isFinite(prev) || prev <= 0 || ms < prev) {
    data.seeds[key] = ms;
    localStorage.setItem(BEST_KEY, JSON.stringify(data));
    return { best: ms, fresh: true };
  }
  return { best: prev, fresh: false };
}
