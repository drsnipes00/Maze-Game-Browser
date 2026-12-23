import { applyCollected, applySprung, clockStep, createWorld, msUntilTurn, offsetsForStep, worldPose } from "./world.js";
import { COSTS, RELIC_LINES, canPay, costLabel, createSim, objectiveText, pathReadyIn, transferChest, tryCraft, update } from "./sim.js";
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
  oilEdge: false,
  wedgeEdge: false,
  cssX: window.innerWidth / 2,
  cssY: window.innerHeight / 2,
};

const held = { up: false, down: false, left: false, right: false, hide: false, sprint: false };
const touch = { up: false, down: false, left: false, right: false, hide: false, sprint: false };
let playing = false;

function syncInput() {
  input.up = held.up || touch.up;
  input.down = held.down || touch.down;
  input.left = held.left || touch.left;
  input.right = held.right || touch.right;
  input.hide = held.hide || touch.hide;
  input.sprint = held.sprint || touch.sprint;
}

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
  if (key === " " || key === "e" || key === "]" || key === "f" || key === "g" || key === "h" || key === "r" || key === "control") event.preventDefault();
  if (keyMap[key]) {
    held[keyMap[key]] = true;
    event.preventDefault();
  }
  if (key === "control") held.hide = true;
  if (event.code === "ShiftLeft") held.sprint = true;
  if (event.repeat) return;
  if (key === " ") input.spaceEdge = true;
  if (key === "e") input.useEdge = true;
  if (key === "f") input.placeEdge = true;
  if (key === "g") input.throwEdge = true;
  if (key === "h") input.oilEdge = true;
  if (key === "r") input.wedgeEdge = true;
  if (event.key === "]") input.debugEdge = true;
});

window.addEventListener("keyup", (event) => {
  const key = event.key.toLowerCase();
  const mapped = keyMap[key];
  if (mapped) held[mapped] = false;
  if (key === "control") held.hide = false;
  if (event.code === "ShiftLeft") held.sprint = false;
});

window.addEventListener("blur", () => {
  held.hide = false;
  held.sprint = false;
  touch.hide = false;
  touch.sprint = false;
  touch.up = false;
  touch.down = false;
  touch.left = false;
  touch.right = false;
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

function showTouch() {
  document.body.classList.add("touch");
  document.getElementById("touch").hidden = false;
}

if (window.matchMedia("(pointer: coarse)").matches) showTouch();
window.addEventListener("touchstart", showTouch, { passive: true });

const stick = document.getElementById("stick");
const stickKnob = document.getElementById("stick-knob");
let stickId = null;

function setStick(clientX, clientY) {
  const rect = stick.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const mag = Math.hypot(dx, dy);
  const max = 36;
  if (mag > max) {
    dx = (dx / mag) * max;
    dy = (dy / mag) * max;
  }
  stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  const dead = 12;
  touch.left = dx < -dead;
  touch.right = dx > dead;
  touch.up = dy < -dead;
  touch.down = dy > dead;
}

function clearStick() {
  stickId = null;
  stickKnob.style.transform = "translate(0, 0)";
  touch.up = false;
  touch.down = false;
  touch.left = false;
  touch.right = false;
}

stick.addEventListener("pointerdown", (event) => {
  unlockAudio();
  stickId = event.pointerId;
  try { stick.setPointerCapture(event.pointerId); } catch { /* capture is optional */ }
  setStick(event.clientX, event.clientY);
  event.preventDefault();
});
stick.addEventListener("pointermove", (event) => {
  if (event.pointerId !== stickId) return;
  setStick(event.clientX, event.clientY);
});
stick.addEventListener("pointerup", clearStick);
stick.addEventListener("pointercancel", clearStick);

for (const button of document.querySelectorAll("#touch-actions button")) {
  const hold = button.dataset.hold;
  const edge = button.dataset.edge;
  button.addEventListener("pointerdown", (event) => {
    unlockAudio();
    event.preventDefault();
    if (hold) {
      touch[hold] = true;
      button.classList.add("held");
    }
    if (edge === "space") input.spaceEdge = true;
    if (edge === "use") input.useEdge = true;
    if (edge === "trap") input.placeEdge = true;
    if (edge === "hour") input.throwEdge = true;
    if (edge === "oil") input.oilEdge = true;
    if (edge === "wedge") input.wedgeEdge = true;
  });
  const release = () => {
    if (!hold) return;
    touch[hold] = false;
    button.classList.remove("held");
  };
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse") return;
  unlockAudio();
  aimFromEvent(event);
});
canvas.addEventListener("pointermove", (event) => {
  if (event.pointerType === "mouse") return;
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
document.getElementById("craft-oil").addEventListener("click", () => tryCraft(sim, "oil", performance.now()));
document.getElementById("craft-wedge").addEventListener("click", () => tryCraft(sim, "wedge", performance.now()));

const title = document.getElementById("title");
const continueRun = document.getElementById("continue-run");
const enterGlade = document.getElementById("enter-glade");
if (save) {
  continueRun.hidden = false;
  enterGlade.hidden = true;
}

function beginPlay() {
  playing = true;
  title.hidden = true;
  unlockAudio();
}

continueRun.addEventListener("click", beginPlay);
enterGlade.addEventListener("click", beginPlay);
document.getElementById("title-new").addEventListener("click", () => {
  abandoning = true;
  saveNewRun();
  location.reload();
});

const chestPanel = document.getElementById("chest");
const chestCounts = document.getElementById("chest-counts");
chestPanel.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  transferChest(sim, button.dataset.item, button.dataset.dir);
});

const sap = document.getElementById("sap");
const stone = document.getElementById("stone");
const relics = document.getElementById("relics");
const traps = document.getElementById("traps");
const hours = document.getElementById("hours");
const oils = document.getElementById("oils");
const wedges = document.getElementById("wedges");
const keyChip = document.getElementById("key");
const exitKey = document.getElementById("exit-key");
const craft = document.getElementById("craft");
const craftKey = document.getElementById("craft-key");
const craftTrap = document.getElementById("craft-trap");
const craftLure = document.getElementById("craft-lure");
const craftOil = document.getElementById("craft-oil");
const craftWedge = document.getElementById("craft-wedge");
const victory = document.getElementById("victory");
const victoryTime = document.getElementById("victory-time");
const victoryBest = document.getElementById("victory-best");
const victorySeed = document.getElementById("victory-seed");
const victoryLines = document.getElementById("victory-lines");
const victoryFalls = document.getElementById("victory-falls");
const victoryStory = document.getElementById("victory-story");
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
  oils.textContent = now < (sim.oilUntil || 0)
    ? `${sim.inventory.oils || 0} · burning`
    : String(sim.inventory.oils || 0);
  wedges.textContent = String(sim.inventory.wedges || 0);
  const held = Object.entries(sim.inventory.keys)
    .filter(([, has]) => has)
    .map(([ring]) => ring);
  keyChip.textContent = held.length ? `Gold key ${held.join(", ")}` : "No gold key";
  keyChip.classList.toggle("lit", held.length > 0);
  exitKey.textContent = sim.inventory.hasExitKey ? "Exit key" : "No exit key";
  exitKey.classList.toggle("lit", sim.inventory.hasExitKey);
  const atWorkshop = Boolean(sim.buildings.workshop && sim.nearPlot && sim.nearPlot.id === "workshop" && !sim.won);
  craft.hidden = !atWorkshop || !playing;
  chestPanel.hidden = !playing || !sim.chestOpen;
  chestCounts.textContent = `Chest: ${sim.chest.sap} sap, ${sim.chest.stone} stone, ${sim.chest.relics} relics.`;
  for (const button of chestPanel.querySelectorAll("button")) {
    const item = button.dataset.item;
    const dir = button.dataset.dir;
    button.disabled = dir === "in" ? !(sim.inventory[item] > 0) : !(sim.chest[item] > 0);
  }
  const exitOutstanding = sim.inventory.hasExitKey || sim.bags.some((bag) => bag.hasExitKey);
  craftKey.textContent = `Exit key · ${costLabel(COSTS.exitKey)}`;
  craftTrap.textContent = `Stun trap · ${costLabel(COSTS.trap)}`;
  craftLure.textContent = `Cracked hour · ${costLabel(COSTS.lure)}`;
  craftOil.textContent = `Lamp oil · ${costLabel(COSTS.oil)}`;
  craftWedge.textContent = `Door wedge · ${costLabel(COSTS.wedge)}`;
  craftKey.disabled = exitOutstanding || !canPay(sim.inventory, COSTS.exitKey);
  craftTrap.disabled = sim.inventory.traps >= 3 || !canPay(sim.inventory, COSTS.trap);
  craftLure.disabled = (sim.inventory.lures || 0) >= 2 || !canPay(sim.inventory, COSTS.lure);
  craftOil.disabled = (sim.inventory.oils || 0) >= 2 || !canPay(sim.inventory, COSTS.oil);
  craftWedge.disabled = (sim.inventory.wedges || 0) >= 2 || !canPay(sim.inventory, COSTS.wedge);
  journalEmpty.hidden = sim.journal.length > 0;
  journalLines.innerHTML = "";
  for (const index of sim.journal) {
    const item = document.createElement("li");
    item.textContent = RELIC_LINES[index];
    journalLines.appendChild(item);
  }
  mazeId.textContent = String(sim.world.seed);
  victory.hidden = !sim.won || !playing;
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
    victoryFalls.textContent = sim.falls === 1
      ? "The warden sent you back once."
      : sim.falls
        ? `The warden sent you back ${sim.falls} times.`
        : "The warden never sent you back.";
    const whole = sim.journal.length === RELIC_LINES.length;
    victoryStory.hidden = !whole;
    victoryStory.textContent = whole
      ? "Every keeper line is in your hands. The rings were turned so the glade could forget the road. You kept their count, and the arch remembers the way out."
      : "";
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
  syncInput();
  if (!playing) {
    const step = clockStep(now, sim.debugSteps);
    sim.offsets = offsetsForStep(step);
    sim.displayOffsets = { ...sim.offsets };
  }
  const pose = worldPose(sim.player, sim.displayOffsets || sim.offsets);
  const rect = canvas.getBoundingClientRect();
  const scale = cameraScale(rect.width, rect.height);
  input.aim = {
    x: (input.cssX - rect.width / 2) / scale + pose.x,
    y: (input.cssY - rect.height / 2) / scale + pose.y,
  };
  if (playing) update(sim, input, dt, now);
  input.spaceEdge = false;
  input.useEdge = false;
  input.placeEdge = false;
  input.throwEdge = false;
  input.oilEdge = false;
  input.wedgeEdge = false;
  input.debugEdge = false;
  render(ctx, canvas, sim, now);
  playEar(sim, now);
  paintHud(now);
  if (playing && !abandoning && (sim.dirty || now - lastSave > 2000)) {
    saveGame(sim);
    sim.dirty = false;
    lastSave = now;
  }
  requestAnimationFrame(frame);
}

window.addEventListener("beforeunload", () => {
  if (playing && !abandoning) saveGame(sim);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && playing && !abandoning) saveGame(sim);
});

function formatRun(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

window.__game = { sim, world, input };
requestAnimationFrame(frame);
