import { applyCollected, applySprung, clockStep, createWorld, msUntilTurn, offsetsForStep, worldPose } from "./world.js";
import { COSTS, RELIC_LINES, canPay, costLabel, createSim, objectiveText, pathReadyIn, tryCraft, update } from "./sim.js";
import { cameraScale, render } from "./render.js";
import { considerBest, loadSave, saveGame, saveNewRun } from "./save.js";
import { playEar, unlockAudio } from "./audio.js";

const canvas = document.getElementById("view");
const ctx = canvas.getContext("2d");
const save = loadSave();
const world = createWorld(save?.seed);
if (save?.picked) applyCollected(world, save.picked);
if (save?.sprung) applySprung(world, save.sprung);
const sim = createSim(world, save);

const input = {
  up: false,
  down: false,
  left: false,
  right: false,
  aim: null,
  spaceEdge: false,
  useEdge: false,
  placeEdge: false,
  hide: false,
  sprint: false,
  debugEdge: false,
  throwEdge: false,
  cssX: window.innerWidth / 2,
  cssY: window.innerHeight / 2,
};

const keyMap = {
  w: "up",
  arrowup: "up",
  s: "down",
  arrowdown: "down",
  a: "left",
  arrowleft: "left",
  d: "right",
  arrowright: "right",
};

window.addEventListener("keydown", (event) => {
  unlockAudio();
  const typing = event.target && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA");
  if (typing) return;
  const key = event.key.toLowerCase();
  if (event.code === "ShiftLeft") {
    input.sprint = true;
    event.preventDefault();
  }
  if (key === " " || key === "e" || key === "]" || key === "f" || key === "g" || key === "control") event.preventDefault();
  if (keyMap[key]) {
    input[keyMap[key]] = true;
    event.preventDefault();
  }
  if (key === "control") input.hide = true;
  if (event.repeat) return;
  if (key === " ") input.spaceEdge = true;
  if (key === "e") input.useEdge = true;
  if (key === "f") input.placeEdge = true;
  if (key === "g") input.throwEdge = true;
  if (event.key === "]") input.debugEdge = true;
});

window.addEventListener("keyup", (event) => {
  const key = event.key.toLowerCase();
  const mapped = keyMap[key];
  if (mapped) input[mapped] = false;
  if (key === "control") input.hide = false;
  if (event.code === "ShiftLeft") input.sprint = false;
});

window.addEventListener("blur", () => {
  input.hide = false;
  input.sprint = false;
});

function aimFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  input.cssX = event.clientX - rect.left;
  input.cssY = event.clientY - rect.top;
}

window.addEventListener("mousemove", aimFromEvent);
window.addEventListener("mousedown", (event) => {
  unlockAudio();
  aimFromEvent(event);
});

let abandoning = false;
document.getElementById("new-run").addEventListener("click", () => {
  abandoning = true;
  saveNewRun();
  location.reload();
});
document.getElementById("seed-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = document.getElementById("seed-input").value.trim();
  const seed = Number(raw);
  if (!raw || !Number.isInteger(seed) || seed < 1 || seed > 0x7ffffffe) {
    sim.note = "Type a maze number to play that maze.";
    sim.noteUntil = performance.now() + 2200;
    return;
  }
  abandoning = true;
  saveNewRun(seed);
  location.reload();
});
document.getElementById("journal-toggle").addEventListener("click", () => {
  const panel = document.getElementById("journal");
  panel.hidden = !panel.hidden;
});
document.getElementById("craft-key").addEventListener("click", () => tryCraft(sim, "exit", performance.now()));
document.getElementById("craft-trap").addEventListener("click", () => tryCraft(sim, "trap", performance.now()));
document.getElementById("craft-lure").addEventListener("click", () => tryCraft(sim, "lure", performance.now()));

const sap = document.getElementById("sap");
const stone = document.getElementById("stone");
const relics = document.getElementById("relics");
const traps = document.getElementById("traps");
const hours = document.getElementById("hours");
const keyChip = document.getElementById("key");
const exitKey = document.getElementById("exit-key");
const craft = document.getElementById("craft");
const craftKey = document.getElementById("craft-key");
const craftTrap = document.getElementById("craft-trap");
const craftLure = document.getElementById("craft-lure");
const victory = document.getElementById("victory");
const victoryTime = document.getElementById("victory-time");
const victoryBest = document.getElementById("victory-best");
const victorySeed = document.getElementById("victory-seed");
const victoryLines = document.getElementById("victory-lines");
const journalEmpty = document.getElementById("journal-empty");
const journalLines = document.getElementById("journal-lines");
const mazeId = document.getElementById("maze-id");
const runTime = document.getElementById("run-time");
const breathFill = document.getElementById("breath-fill");
const breath = document.getElementById("breath");
const staminaFill = document.getElementById("stamina-fill");
const stamina = document.getElementById("stamina");
const timer = document.getElementById("timer");
const door = document.getElementById("door");
const ability = document.getElementById("ability");
const objective = document.getElementById("objective");
const prompt = document.getElementById("prompt");

function paintHud(now) {
  objective.textContent = objectiveText(sim);
  sap.textContent = String(sim.inventory.sap);
  stone.textContent = String(sim.inventory.stone);
  relics.textContent = String(sim.inventory.relics);
  traps.textContent = String(sim.inventory.traps);
  hours.textContent = String(sim.inventory.lures || 0);
  const held = Object.entries(sim.inventory.keys)
    .filter(([, has]) => has)
    .map(([ring]) => ring);
  keyChip.textContent = held.length ? `Gold key ${held.join(", ")}` : "No gold key";
  keyChip.classList.toggle("lit", held.length > 0);
  exitKey.textContent = sim.inventory.hasExitKey ? "Exit key" : "No exit key";
  exitKey.classList.toggle("lit", sim.inventory.hasExitKey);
  const atWorkshop = Boolean(sim.buildings.workshop && sim.nearPlot && sim.nearPlot.id === "workshop" && !sim.won);
  craft.hidden = !atWorkshop;
  const exitOutstanding = sim.inventory.hasExitKey || sim.bags.some((bag) => bag.hasExitKey);
  craftKey.textContent = `Exit key · ${costLabel(COSTS.exitKey)}`;
  craftTrap.textContent = `Stun trap · ${costLabel(COSTS.trap)}`;
  craftLure.textContent = `Cracked hour · ${costLabel(COSTS.lure)}`;
  craftKey.disabled = exitOutstanding || !canPay(sim.inventory, COSTS.exitKey);
  craftTrap.disabled = sim.inventory.traps >= 3 || !canPay(sim.inventory, COSTS.trap);
  craftLure.disabled = (sim.inventory.lures || 0) >= 2 || !canPay(sim.inventory, COSTS.lure);
  journalEmpty.hidden = sim.journal.length > 0;
  journalLines.innerHTML = "";
  for (const index of sim.journal) {
    const item = document.createElement("li");
    item.textContent = RELIC_LINES[index];
    journalLines.appendChild(item);
  }
  mazeId.textContent = String(sim.world.seed);
  victory.hidden = !sim.won;
  runTime.textContent = formatRun(sim.elapsed);
  const maxBreath = sim.stats.breathMax || 100;
  const maxStamina = sim.stats.staminaMax || 100;
  breathFill.style.width = `${Math.max(0, Math.min(100, (sim.breath / maxBreath) * 100))}%`;
  staminaFill.style.width = `${Math.max(0, Math.min(100, (sim.stamina / maxStamina) * 100))}%`;
  breath.classList.toggle("spent", sim.breathless);
  stamina.classList.toggle("spent", sim.winded);
  if (sim.won && sim.bestFresh == null) {
    const result = considerBest(sim.world.seed, sim.elapsed);
    sim.bestFresh = result.fresh;
    sim.bestMs = result.best;
  }
  if (sim.won) {
    victoryTime.textContent = formatRun(sim.elapsed);
    victoryBest.textContent = sim.bestFresh ? "A new best on this maze." : `Best on this maze ${formatRun(sim.bestMs)}`;
    victorySeed.textContent = `Maze ${sim.world.seed}`;
    victoryLines.textContent = `Keeper lines kept: ${sim.journal.length} of ${RELIC_LINES.length}`;
  }
  const left = msUntilTurn(now);
  timer.classList.toggle("soon", left < 8000);
  const secs = Math.ceil(left / 1000);
  const minutes = Math.floor(secs / 60);
  timer.textContent = `${minutes}:${String(secs % 60).padStart(2, "0")}`;
  if (sim.nearDoor && !sim.nearDoor.open) door.textContent = `Ring ${sim.nearDoor.opens} door in reach`;
  else {
    let closed = null;
    for (let ring = 2; ring <= 4; ring++) {
      if (!sim.open[ring]) {
        closed = ring;
        break;
      }
    }
    door.textContent = closed ? `Ring ${closed} barred` : "All rings open";
  }
  const cool = pathReadyIn(sim, now);
  if (now < sim.pathUntil) ability.textContent = "Path shining";
  else if (cool > 0) ability.textContent = `Path ${Math.ceil(cool / 1000)}s`;
  else ability.textContent = "Path ready";
  prompt.textContent = now < sim.noteUntil ? sim.note : sim.hint;
}

let last = performance.now();
let lastSave = 0;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const step = clockStep(now, sim.debugSteps);
  sim.offsets = offsetsForStep(step);
  const pose = worldPose(sim.player, sim.offsets);
  const rect = canvas.getBoundingClientRect();
  const scale = cameraScale(rect.width, rect.height);
  input.aim = {
    x: (input.cssX - rect.width / 2) / scale + pose.x,
    y: (input.cssY - rect.height / 2) / scale + pose.y,
  };
  update(sim, input, dt, now);
  input.spaceEdge = false;
  input.useEdge = false;
  input.placeEdge = false;
  input.throwEdge = false;
  input.debugEdge = false;
  render(ctx, canvas, sim, now);
  playEar(sim, now);
  paintHud(now);
  if (!abandoning && (sim.dirty || now - lastSave > 2000)) {
    saveGame(sim);
    sim.dirty = false;
    lastSave = now;
  }
  requestAnimationFrame(frame);
}

window.addEventListener("beforeunload", () => {
  if (!abandoning) saveGame(sim);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && !abandoning) saveGame(sim);
});

function formatRun(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

window.__game = { sim, world, input };
requestAnimationFrame(frame);
