import {
  ENEMY_RADIUS,
  GATE_ANGLE,
  PLAYER_RADIUS,
  LAPS,
  R,
  RING_COUNT,
  SECTORS,
  SECTOR_ANGLE,
  lapFromRadius,
  boundaryRadius,
  castRay,
  cellCenter,
  collectWalls,
  lapRadii,
  localToWorldAngle,
  mod,
  outerRadius,
  wedgeWorldSector,
  polarToXY,
  poseFromCartesian,
  sectorAngles,
  worldPose,
} from "./world.js";
import { CHEST, PLOTS, WARDEN_CONE, WARDEN_SIGHT, bagWorld, enemyPosition, sightRange } from "./sim.js";

const VIEW_SPAN = 540;
const buffers = {};
const images = {};
const patterns = {};
const gait = { playerUntil: 0, foeUntil: 0 };
let patternCanvas = null;

const SPRITE_FILES = [
  "player-front-idle-0",
  "player-front-idle-1",
  "player-front-walk-0",
  "player-front-walk-1",
  "player-side-idle-0",
  "player-side-idle-1",
  "player-side-walk-0",
  "player-side-walk-1",
  "player-back-idle-0",
  "player-back-idle-1",
  "player-back-walk-0",
  "player-back-walk-1",
  "player-hide-0",
  "player-hide-1",
  "warden-front-idle-0",
  "warden-front-idle-1",
  "warden-front-walk-0",
  "warden-front-walk-1",
  "warden-side-idle-0",
  "warden-side-idle-1",
  "warden-side-walk-0",
  "warden-side-walk-1",
  "warden-back-idle-0",
  "warden-back-idle-1",
  "warden-back-walk-0",
  "warden-back-walk-1",
  "warden-front-strike",
  "warden-side-strike",
  "warden-back-strike",
  "warden-front-stun",
  "warden-side-stun",
  "warden-back-stun",
  "items-sap",
  "items-stone",
  "items-hourglass",
  "items-key",
  "items-pack",
  "glade-grass",
  "glade-fire-0",
  "glade-fire-1",
  "glade-chest",
  "glade-chest-open",
  "glade-gate",
  "glade-bench",
  "glade-lantern-0",
  "glade-lantern-1",
  "glade-tent",
  "glade-lodge",
];

for (const name of SPRITE_FILES) loadImage(name, `assets/sprites/${name}.png`);
for (let ring = 1; ring <= RING_COUNT; ring++) loadImage(`floor${ring}`, `assets/sprites/floor${ring}.jpg`);

function loadImage(name, src) {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  images[name] = img;
}

function readyImage(name) {
  const img = images[name];
  return img && img.complete && img.naturalWidth ? img : null;
}

function drawSprite(ctx, name, x, y, height, options = {}) {
  const img = readyImage(name);
  if (!img) return false;
  const width = height * (img.naturalWidth / img.naturalHeight);
  const anchor = options.anchor ?? 0.5;
  ctx.save();
  ctx.translate(x, y);
  if (options.flip) ctx.scale(-1, 1);
  if (options.rotate) ctx.rotate(options.rotate);
  if (options.alpha != null) ctx.globalAlpha *= options.alpha;
  ctx.drawImage(img, -width / 2, -height * anchor, width, height);
  ctx.restore();
  return true;
}

function drawShadow(ctx, x, y, rx, ry, alpha = 0.34) {
  ctx.fillStyle = `rgba(8, 10, 14, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function facesLeft(facing) {
  return Math.cos(facing) < -0.08;
}

function frameBit(now, ms) {
  return Math.floor(now / ms) % 2;
}

function facingBand(facing) {
  const rise = Math.sin(facing);
  if (rise < -0.42) return "back";
  if (rise > 0.42) return "front";
  return "side";
}

function sideFlip(facing) {
  return facingBand(facing) === "side" && facesLeft(facing);
}

function playerSideFlip(facing) {
  return facingBand(facing) === "side" && !facesLeft(facing);
}

function playerSprite(sim, now) {
  if (sim.hiding) return `player-hide-${frameBit(now, 420)}`;
  const moving = now < gait.playerUntil;
  const band = facingBand(sim.facing);
  return `player-${band}-${moving ? "walk" : "idle"}-${frameBit(now, moving ? 150 : 380)}`;
}

function wardenSprite(sim, now, facing) {
  const band = facingBand(facing);
  if (now < sim.enemy.stunUntil) return `warden-${band}-stun`;
  if (now < sim.enemy.strikeUntil) return `warden-${band}-strike`;
  const moving = now < gait.foeUntil;
  return `warden-${band}-${moving ? "walk" : "idle"}-${frameBit(now, moving ? 160 : 420)}`;
}

function noteMotion(sim, now) {
  if (sim.playerMoved) gait.playerUntil = now + 140;
  if (sim.foeMoved) gait.foeUntil = now + 140;
}

export function cameraScale(width, height) {
  return Math.min(width, height) / VIEW_SPAN;
}

function buffer(name, width, height) {
  let canvas = buffers[name];
  if (!canvas) {
    canvas = document.createElement("canvas");
    buffers[name] = canvas;
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

function applyCamera(ctx, pose, scale, dpr, width, height, shakeX = 0, shakeY = 0) {
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (width / 2 - pose.x * scale + shakeX),
    dpr * (height / 2 - pose.y * scale + shakeY),
  );
}

function fillAnnulus(ctx, r0, r1, a0, a1) {
  ctx.beginPath();
  ctx.arc(0, 0, r1, a0, a1, false);
  ctx.arc(0, 0, Math.max(r0, 0.01), a1, a0, true);
  ctx.closePath();
  ctx.fill();
}

function strokeArc(ctx, wall) {
  ctx.beginPath();
  ctx.arc(0, 0, wall.r, wall.a0, wall.a1, false);
  ctx.stroke();
}

function strokeRadial(ctx, wall) {
  const a = polarToXY(wall.r0, wall.angle);
  const b = polarToXY(wall.r1, wall.angle);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function strokeWall(ctx, wall) {
  if (wall.type === "arc") strokeArc(ctx, wall);
  else strokeRadial(ctx, wall);
}

function floorColor(cell, ring) {
  if (cell.exit) return "#3d5278";
  if (cell.key) return "#6a5430";
  if (cell.room) return ["#8a6844", "#4a6284", "#4e7058", "#7a484c"][ring - 1];
  const stripe = cell.sector % 2 === 0;
  const shades = [
    ["#6d543c", "#5c4632"],
    ["#3a4e6c", "#30425c"],
    ["#3c5a48", "#324c3c"],
    ["#5c383c", "#4c2e32"],
  ];
  return shades[ring - 1][stripe ? 0 : 1];
}

function floorPattern(ctx, ring, offset) {
  const img = readyImage(`floor${ring}`);
  if (!img) return null;
  if (patternCanvas !== ctx.canvas) {
    for (const key of Object.keys(patterns)) delete patterns[key];
    patternCanvas = ctx.canvas;
  }
  let pattern = patterns[ring];
  if (!pattern) {
    pattern = ctx.createPattern(img, "repeat");
    patterns[ring] = pattern;
  }
  const scale = 78 / img.naturalWidth;
  const angle = ((offset || 0) * SECTOR_ANGLE * 180) / Math.PI;
  if (pattern.setTransform) pattern.setTransform(new DOMMatrix().rotate(angle).scale(scale));
  return pattern;
}

function drawBuilding(ctx, plot, rank, now) {
  const spot = polarToXY(plot.r, plot.angle);
  ctx.save();
  ctx.translate(spot.x, spot.y);
  if (!rank) {
    ctx.strokeStyle = "rgba(232, 214, 176, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(40, 32, 24, 0.45)";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.restore();

  const sprites = {
    workshop: "glade-bench",
    lantern: `glade-lantern-${frameBit(now, 260)}`,
    trail: "glade-tent",
    map: "glade-lodge",
    hearth: `glade-fire-${frameBit(now, 140)}`,
  };
  const heights = {
    workshop: 28,
    lantern: 42,
    trail: 40,
    map: 44,
    hearth: 30,
  };
  const name = sprites[plot.id];
  const height = (heights[plot.id] || 36) + (rank > 1 ? 4 : 0) + (rank > 2 ? 3 : 0);
  drawShadow(ctx, spot.x, spot.y + 8, height * 0.38, 7, 0.28);
  if (plot.id === "hearth") {
    const glow = ctx.createRadialGradient(spot.x, spot.y - 6, 2, spot.x, spot.y - 6, 28);
    glow.addColorStop(0, "rgba(255, 176, 80, 0.5)");
    glow.addColorStop(1, "rgba(255, 140, 50, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y - 6, 28, 0, Math.PI * 2);
    ctx.fill();
  }
  if (plot.id === "lantern") {
    const glow = ctx.createRadialGradient(spot.x + 8, spot.y - 4, 2, spot.x + 8, spot.y - 4, rank > 1 ? 34 : 24);
    glow.addColorStop(0, rank > 1 ? "rgba(255, 214, 120, 0.55)" : "rgba(255, 176, 80, 0.4)");
    glow.addColorStop(1, "rgba(255, 160, 60, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(spot.x + 8, spot.y - 4, rank > 1 ? 34 : 24, 0, Math.PI * 2);
    ctx.fill();
  }
  if (drawSprite(ctx, name, spot.x, spot.y + 6, height, { anchor: 0.82 })) return;

  ctx.save();
  ctx.translate(spot.x, spot.y);
  const colors = {
    workshop: ["#6a4a2e", "#e2c08a"],
    lantern: ["#8a5a22", "#ffd27a"],
    trail: ["#2f6a45", "#b7e2c3"],
    map: ["#2c4570", "#c5d7ff"],
    hearth: ["#6a4030", "#ffb15a"],
  };
  const [wall, trim] = colors[plot.id] || ["#6a4a2e", "#e2c08a"];
  ctx.fillStyle = wall;
  ctx.fillRect(-14, -12, 28, 24);
  ctx.fillStyle = trim;
  ctx.fillRect(-16, -16, 32, 8);
  ctx.restore();
}

function drawGlade(ctx, sim, now) {
  const grass = ctx.createRadialGradient(0, 0, 16, 0, 0, R.glade);
  grass.addColorStop(0, "#4e9a62");
  grass.addColorStop(0.55, "#2b6b42");
  grass.addColorStop(1, "#173d28");
  ctx.fillStyle = grass;
  ctx.beginPath();
  ctx.arc(0, 0, R.glade, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#6d4c32";
  ctx.lineWidth = 16;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 8);
  const mouth = polarToXY(R.glade - 8, GATE_ANGLE);
  ctx.lineTo(mouth.x, mouth.y);
  ctx.stroke();

  const bushes = [
    [108, 0.55],
    [112, 2.05],
    [104, -2.2],
    [114, 1.35],
    [96, 2.7],
    [100, -0.85],
  ];
  for (const [radius, angle] of bushes) {
    const p = polarToXY(radius, angle);
    if (!drawSprite(ctx, "glade-grass", p.x, p.y, 28, { anchor: 0.62 })) {
      ctx.fillStyle = "#1d5a34";
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 14, 9, angle, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const fire = polarToXY(96, Math.PI / 2);
  const flick = 0.92 + Math.sin(now / 90) * 0.05 + Math.sin(now / 47) * 0.03;
  drawShadow(ctx, fire.x, fire.y + 8, 16, 6, 0.3);
  if (!drawSprite(ctx, `glade-fire-${frameBit(now, 140)}`, fire.x, fire.y + 4, 36, { anchor: 0.7 })) {
    ctx.fillStyle = "#5e5348";
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.arc(fire.x + Math.cos(angle) * 16, fire.y + Math.sin(angle) * 16, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255, 150, 46, 0.95)";
    ctx.beginPath();
    ctx.ellipse(fire.x, fire.y - 2, 6.5, 13 * flick, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const gate = polarToXY(R.glade + 4, GATE_ANGLE);
  drawShadow(ctx, gate.x, gate.y + 10, 22, 7, 0.28);
  if (!drawSprite(ctx, "glade-gate", gate.x, gate.y + 8, 54, { anchor: 0.78 })) {
    const [a0, a1] = sectorAngles(0);
    ctx.strokeStyle = "#e6d3b0";
    ctx.lineWidth = 7;
    for (const angle of [a0, a1]) {
      const inner = polarToXY(R.glade - 4, angle);
      const outer = polarToXY(R.glade + 20, angle);
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.stroke();
    }
  }

  for (const plot of PLOTS) drawBuilding(ctx, plot, sim.buildings[plot.id], now);
  drawChest(ctx, sim);
}

function drawChest(ctx, sim) {
  const spot = polarToXY(CHEST.r, CHEST.angle);
  drawShadow(ctx, spot.x, spot.y + 8, 14, 5, 0.3);
  if (drawSprite(ctx, sim.chestOpen ? "glade-chest-open" : "glade-chest", spot.x, spot.y + 2, sim.chestOpen ? 32 : 28, { anchor: 0.7 })) {
    return;
  }
  ctx.save();
  ctx.translate(spot.x, spot.y);
  ctx.fillStyle = "#6a4528";
  ctx.fillRect(-11, -7, 22, 14);
  ctx.fillStyle = sim.chestOpen ? "#c4a46a" : "#8a5a32";
  ctx.fillRect(-11, -10, 22, 6);
  ctx.strokeStyle = "#e6c48a";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-11, -10, 22, 17);
  ctx.fillStyle = "#f0d078";
  ctx.fillRect(-2, -3, 4, 4);
  ctx.restore();
}

function drawFloors(ctx, sim, offsets) {
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    const offset = offsets[ring] || 0;
    const pattern = floorPattern(ctx, ring, offset);
    for (const cell of sim.world.cells[ring]) {
      const worldSector = mod(cell.sector + offset, SECTORS);
      const [a0, a1] = sectorAngles(worldSector);
      const { inner, outer } = lapRadii(ring, cell.lap);
      ctx.fillStyle = pattern || floorColor(cell, ring);
      fillAnnulus(ctx, inner, outer, a0, a1);
      if (!pattern) continue;
      if (cell.room) {
        ctx.fillStyle = "rgba(255, 236, 200, 0.08)";
        fillAnnulus(ctx, inner, outer, a0, a1);
      }
      if (cell.key) {
        ctx.fillStyle = "rgba(255, 196, 72, 0.28)";
        fillAnnulus(ctx, inner, outer, a0, a1);
      }
      if (cell.exit) {
        ctx.fillStyle = "rgba(120, 160, 255, 0.3)";
        fillAnnulus(ctx, inner, outer, a0, a1);
      }
    }
  }
}

function drawRingSeams(ctx, sim, now) {
  const turning = sim.turning || 0;
  if (turning <= 0.01) return;
  ctx.save();
  ctx.strokeStyle = `rgba(232, 208, 164, ${0.32 * turning})`;
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 16]);
  for (let ring = 0; ring < RING_COUNT; ring++) {
    const r = ring === 0 ? R.glade : boundaryRadius(ring);
    ctx.lineDashOffset = (ring % 2 === 0 ? -1 : 1) * (now * 0.08);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawWalls(ctx, walls) {
  ctx.lineCap = "butt";
  const groups = { wall: [], door: [], exit: [] };
  for (const wall of walls) (groups[wall.kind] || groups.wall).push(wall);

  ctx.strokeStyle = "#12151e";
  ctx.lineWidth = 12;
  for (const wall of groups.wall) strokeWall(ctx, wall);
  ctx.strokeStyle = "#e6ebf5";
  ctx.lineWidth = 3.5;
  for (const wall of groups.wall) strokeWall(ctx, wall);

  ctx.strokeStyle = "#8a4e28";
  ctx.lineWidth = 10;
  for (const wall of groups.door) strokeWall(ctx, wall);
  ctx.strokeStyle = "#e2b07a";
  ctx.lineWidth = 2;
  for (const wall of groups.door) {
    strokeWall(ctx, wall);
    if (wall.type !== "arc") continue;
    const span = wall.a1 - wall.a0;
    for (let i = 1; i <= 3; i++) {
      const angle = wall.a0 + (span * i) / 4;
      const a = polarToXY(wall.r - 12, angle);
      const b = polarToXY(wall.r + 12, angle);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "#24365f";
  ctx.lineWidth = 12;
  for (const wall of groups.exit) strokeWall(ctx, wall);
  ctx.strokeStyle = "#9ec0ff";
  ctx.lineWidth = 3;
  for (const wall of groups.exit) {
    strokeWall(ctx, wall);
    const mid = (wall.a0 + wall.a1) / 2;
    const p = polarToXY(wall.r - 16, mid);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(mid);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 0);
    ctx.lineTo(0, 8);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.fillStyle = "#d5e4ff";
    ctx.fill();
    ctx.restore();
  }
}

function drawItems(ctx, sim, now, offsets) {
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of sim.world.cells[ring]) {
      if (!cell.sap && !cell.stone && !cell.relic && !cell.key) continue;
      const center = cellCenter(ring, cell.lap, cell.sector, offsets[ring]);
      const bob = Math.sin(now / 280 + cell.sector + ring) * 3;
      const x = center.x + Math.cos(center.angle) * bob;
      const y = center.y + Math.sin(center.angle) * bob;
      if (cell.sap) {
        const sx = x - (cell.stone ? 8 : 0);
        drawShadow(ctx, sx, y + 6, 6, 2.4, 0.28);
        if (!drawSprite(ctx, "items-sap", sx, y, 20, { anchor: 0.62 })) {
          ctx.fillStyle = "#79e6a4";
          ctx.beginPath();
          ctx.ellipse(sx, y, 5, 7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (cell.stone) {
        const sx = x + (cell.sap ? 8 : 0);
        drawShadow(ctx, sx, y + 5, 7, 2.6, 0.28);
        if (!drawSprite(ctx, "items-stone", sx, y + 1, 18, { anchor: 0.58 })) {
          ctx.fillStyle = "#9aafc6";
          ctx.beginPath();
          ctx.arc(sx, y + 1, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (cell.relic) {
        drawShadow(ctx, x, y + 7, 6, 2.4, 0.28);
        if (!drawSprite(ctx, "items-hourglass", x, y, 22, { anchor: 0.62 })) {
          ctx.fillStyle = "#e6c15a";
          ctx.beginPath();
          ctx.moveTo(x, y - 8);
          ctx.lineTo(x + 6, y);
          ctx.lineTo(x, y + 8);
          ctx.lineTo(x - 6, y);
          ctx.closePath();
          ctx.fill();
        }
      }
      if (cell.key) {
        drawShadow(ctx, x, y + 7, 8, 2.6, 0.28);
        if (!drawSprite(ctx, "items-key", x, y, 24, { anchor: 0.58 })) {
          ctx.fillStyle = "#ffd76a";
          ctx.beginPath();
          ctx.arc(x - 4, y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(x, y - 1.6, 12, 3.2);
          ctx.fillRect(x + 7, y - 1.6, 2.4, 6);
        }
      }
    }
  }

  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of sim.world.cells[ring]) {
      if (!cell.hazard || cell.hazardSprung) continue;
      const center = cellCenter(ring, cell.lap, cell.sector, offsets[ring]);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate(center.angle);
      if (cell.hazard === "alarm") {
        ctx.strokeStyle = "rgba(242, 176, 96, 0.95)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, -2, 10, Math.PI, 0);
        ctx.lineTo(10, 6);
        ctx.moveTo(-10, -2);
        ctx.lineTo(-10, 6);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 4, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(242, 176, 96, 0.95)";
        ctx.fill();
      } else {
        ctx.strokeStyle = "rgba(236, 214, 170, 0.95)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(-7, 3, 6, 0.15, Math.PI - 0.15);
        ctx.arc(7, 3, 6, 0.15, Math.PI - 0.15);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  for (const wedge of sim.wedges || []) {
    if (sim.step > wedge.untilStep) continue;
    const worldSector = wedgeWorldSector(wedge, offsets);
    const [a0, a1] = sectorAngles(worldSector);
    const angle = (a0 + a1) / 2;
    const spot = polarToXY(boundaryRadius(wedge.innerRing), angle);
    ctx.save();
    ctx.translate(spot.x, spot.y);
    ctx.rotate(angle);
    ctx.fillStyle = "#c4b49a";
    ctx.beginPath();
    ctx.moveTo(-7, -4);
    ctx.lineTo(8, 0);
    ctx.lineTo(-7, 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#6d5a42";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  for (const trap of sim.traps) {
    const angle = trap.ring ? localToWorldAngle(trap.angle, offsets[trap.ring] || 0) : trap.angle;
    const spot = polarToXY(trap.r, angle);
    ctx.strokeStyle = "#d7dde8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(spot.x - 4, spot.y, 4, Math.PI, 0);
    ctx.arc(spot.x + 4, spot.y, 4, Math.PI, 0);
    ctx.stroke();
  }

  if (sim.lure && now < sim.lure.until) {
    const angle = localToWorldAngle(sim.lure.angle, offsets[sim.lure.ring] || 0);
    const spot = polarToXY(sim.lure.r, angle);
    ctx.strokeStyle = "rgba(240, 208, 120, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 11 + Math.sin(now / 120) * 3, 0, Math.PI * 2);
    ctx.stroke();
    if (!drawSprite(ctx, "items-hourglass", spot.x, spot.y, 16, { anchor: 0.55 })) {
      ctx.fillStyle = "#f0d078";
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const bag of sim.bags) {
    const spot = bagWorld(bag, offsets);
    drawShadow(ctx, spot.x, spot.y + 6, 8, 3, 0.3);
    if (!drawSprite(ctx, "items-pack", spot.x, spot.y, 22, { anchor: 0.62 })) {
      ctx.fillStyle = "#8d6238";
      ctx.beginPath();
      ctx.ellipse(spot.x, spot.y, 9, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#e6c48a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y - 2, 3, Math.PI, 0);
      ctx.stroke();
    }
  }
}

function drawWardenCone(ctx, sim) {
  const foe = enemyPosition(sim);
  const facing = Number.isFinite(sim.enemy.facing) ? sim.enemy.facing : 0;
  const rays = 18;
  const glow = ctx.createRadialGradient(foe.x, foe.y, 6, foe.x, foe.y, WARDEN_SIGHT);
  if (sim.spotted) {
    glow.addColorStop(0, "rgba(255, 64, 78, 0.62)");
    glow.addColorStop(0.55, "rgba(190, 28, 48, 0.28)");
    glow.addColorStop(1, "rgba(140, 16, 32, 0)");
  } else {
    glow.addColorStop(0, "rgba(230, 70, 84, 0.42)");
    glow.addColorStop(0.6, "rgba(170, 32, 48, 0.16)");
    glow.addColorStop(1, "rgba(120, 16, 28, 0)");
  }
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.moveTo(foe.x, foe.y);
  for (let i = 0; i <= rays; i++) {
    const angle = facing - WARDEN_CONE / 2 + (WARDEN_CONE * i) / rays;
    const hit = castRay(foe.x, foe.y, Math.cos(angle), Math.sin(angle), WARDEN_SIGHT, sim.frameWalls);
    ctx.lineTo(hit.x, hit.y);
  }
  ctx.closePath();
  ctx.fill();
}

function drawEnemy(ctx, sim, now) {
  const foe = enemyPosition(sim);
  const facing = Number.isFinite(sim.enemy.facing) ? sim.enemy.facing : 0;
  const stunned = now < sim.enemy.stunUntil;
  const striking = !stunned && now < sim.enemy.strikeUntil;
  const moving = now < gait.foeUntil;
  const pulse = stunned ? 0.2 : 0.55 + Math.sin(now / 140) * 0.45;
  ctx.fillStyle = stunned
    ? "rgba(150, 170, 190, 0.35)"
    : `rgba(180, 32, 48, ${0.25 + pulse * 0.2})`;
  ctx.beginPath();
  ctx.arc(foe.x, foe.y, ENEMY_RADIUS + 8 + pulse * 4, 0, Math.PI * 2);
  ctx.fill();

  const pose = wardenSprite(sim, now, facing);
  drawShadow(ctx, foe.x, foe.y + 10, 14, 5, stunned ? 0.2 : 0.36);
  const drawn = drawSprite(ctx, pose, foe.x, foe.y + 8, striking ? 48 : 44, {
    anchor: 0.78,
    flip: sideFlip(facing),
    alpha: stunned ? 0.55 : 1,
  });
  if (!drawn) {
    ctx.fillStyle = stunned ? "#8d97a6" : "#9f2030";
    ctx.beginPath();
    ctx.arc(foe.x, foe.y, ENEMY_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffd0d4";
    ctx.beginPath();
    ctx.arc(foe.x + Math.cos(facing) * 4 - Math.sin(facing) * 3, foe.y + Math.sin(facing) * 4 + Math.cos(facing) * 3, 1.7, 0, Math.PI * 2);
    ctx.arc(foe.x + Math.cos(facing) * 4 + Math.sin(facing) * 3, foe.y + Math.sin(facing) * 4 - Math.cos(facing) * 3, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  if (striking) {
    ctx.strokeStyle = "rgba(255, 80, 90, 0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(foe.x, foe.y, ENEMY_RADIUS + 16, facing - 0.9, facing + 0.9);
    ctx.stroke();
  }
}

const NEAR_SIGHT = 34;

function visionPoints(pose, facing, stats, walls, distance) {
  const rays = 64;
  const points = [{ x: pose.x, y: pose.y }];
  const start = facing - stats.coneAngle / 2;
  for (let i = 0; i <= rays; i++) {
    const angle = start + (stats.coneAngle * i) / rays;
    points.push(castRay(pose.x, pose.y, Math.cos(angle), Math.sin(angle), distance, walls));
  }
  return points;
}

function nearPoints(pose, walls, distance) {
  const rays = 40;
  const points = [];
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * Math.PI * 2;
    points.push(castRay(pose.x, pose.y, Math.cos(angle), Math.sin(angle), distance, walls));
  }
  return points;
}

function fillPoints(ctx, points) {
  if (points.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();
}

function drawMask(ctx, sim, pose) {
  const stats = sim.stats;
  const distance = sightRange(sim);
  const points = visionPoints(pose, sim.facing, stats, sim.frameWalls, distance);
  const brightness = Math.max(0.2, Math.min(1.6, stats.brightness));
  const shade = (amount) => Math.min(1, amount * brightness);
  const glow = ctx.createRadialGradient(pose.x, pose.y, 6, pose.x, pose.y, distance);
  glow.addColorStop(0, `rgba(255, 244, 230, ${shade(1)})`);
  glow.addColorStop(0.55, `rgba(255, 214, 170, ${shade(0.92)})`);
  glow.addColorStop(0.82, `rgba(255, 176, 110, ${shade(0.55)})`);
  glow.addColorStop(1, "rgba(255, 150, 80, 0)");
  ctx.fillStyle = glow;
  fillPoints(ctx, points);

  const near = nearPoints(pose, sim.frameWalls, NEAR_SIGHT);
  const foot = ctx.createRadialGradient(pose.x, pose.y, 4, pose.x, pose.y, NEAR_SIGHT);
  foot.addColorStop(0, "rgba(255, 236, 210, 0.95)");
  foot.addColorStop(0.7, "rgba(255, 214, 170, 0.72)");
  foot.addColorStop(1, "rgba(255, 180, 110, 0)");
  ctx.fillStyle = foot;
  fillPoints(ctx, near);

  if (sim.player.place === "glade") {
    ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
    ctx.beginPath();
    ctx.arc(0, 0, R.glade, 0, Math.PI * 2);
    ctx.fill();
    const gate = polarToXY(R.glade + 4, GATE_ANGLE);
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, 34, 0, Math.PI * 2);
    ctx.fill();
  }
  return points;
}

function drawPlayer(ctx, pose, sim, now) {
  const blink = now < sim.invulnUntil && Math.sin(now / 70) > 0;
  const sprite = playerSprite(sim, now);
  const height = sim.hiding ? 32 : 42;
  ctx.save();
  ctx.globalAlpha = blink ? 0.35 : 1;
  drawShadow(ctx, pose.x, pose.y + 8, sim.hiding ? 11 : 12, 4.5, 0.32);
  const drawn = drawSprite(ctx, sprite, pose.x, pose.y + 6, height, {
    anchor: 0.74,
    flip: sim.hiding ? facesLeft(sim.facing) : playerSideFlip(sim.facing),
  });
  if (!drawn) {
    const radius = sim.hiding ? 7 : PLAYER_RADIUS;
    ctx.fillStyle = sim.hiding ? "#9bb0c2" : "#f4e7d0";
    ctx.beginPath();
    ctx.arc(pose.x, pose.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2c241c";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffbf6b";
    ctx.beginPath();
    ctx.arc(
      pose.x + Math.cos(sim.facing) * 7.5,
      pose.y + Math.sin(sim.facing) * 7.5,
      3.4,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

function drawPath(ctx, sim, now) {
  const points = sim.pathPoints;
  if (!points || points.length < 2) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(110, 196, 255, 0.28)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
  ctx.strokeStyle = "rgba(186, 230, 255, 0.95)";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 9]);
  ctx.lineDashOffset = -now / 35;
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawDanger(ctx, sim, pose) {
  if (sim.danger <= 0) return;
  const foe = enemyPosition(sim);
  const angle = Math.atan2(foe.y - pose.y, foe.x - pose.x);
  ctx.strokeStyle = `rgba(226, 48, 62, ${0.35 + sim.danger * 0.6})`;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(pose.x, pose.y, 26, angle - 0.55, angle + 0.55);
  ctx.stroke();
}

export function render(ctx, canvas, sim, now) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  const bw = Math.max(1, Math.round(width * dpr));
  const bh = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const offsets = sim.displayOffsets || sim.offsets;
  if (!sim.frameWalls.length) {
    sim.frameWalls = collectWalls(sim.world, offsets, sim.open, sim.wedges, sim.step);
  }
  const pose = worldPose(sim.player, offsets);
  noteMotion(sim, now);
  const turning = sim.turning || 0;
  const shakeX = turning > 0 ? Math.sin(now * 0.045) * 2.2 * turning : 0;
  const shakeY = turning > 0 ? Math.cos(now * 0.063) * 1.8 * turning : 0;
  const scale = cameraScale(width, height);
  const scene = buffer("scene", bw, bh);
  const mask = buffer("mask", bw, bh);
  const sceneCtx = scene.getContext("2d");
  const maskCtx = mask.getContext("2d");
  sceneCtx.setTransform(1, 0, 0, 1, 0, 0);
  sceneCtx.clearRect(0, 0, bw, bh);
  sceneCtx.imageSmoothingEnabled = true;
  maskCtx.setTransform(1, 0, 0, 1, 0, 0);
  maskCtx.clearRect(0, 0, bw, bh);

  applyCamera(sceneCtx, pose, scale, dpr, width, height, shakeX, shakeY);
  drawGlade(sceneCtx, sim, now);
  drawFloors(sceneCtx, sim, offsets);
  drawRingSeams(sceneCtx, sim, now);
  drawWalls(sceneCtx, sim.frameWalls);
  drawItems(sceneCtx, sim, now, offsets);
  drawWardenCone(sceneCtx, sim);
  drawEnemy(sceneCtx, sim, now);

  applyCamera(maskCtx, pose, scale, dpr, width, height, shakeX, shakeY);
  const vision = drawMask(maskCtx, sim, pose);
  const near = nearPoints(pose, sim.frameWalls, NEAR_SIGHT);

  sceneCtx.setTransform(1, 0, 0, 1, 0, 0);
  sceneCtx.globalCompositeOperation = "destination-in";
  sceneCtx.drawImage(mask, 0, 0);
  sceneCtx.globalCompositeOperation = "source-over";

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#07080c";
  ctx.fillRect(0, 0, bw, bh);
  ctx.drawImage(scene, 0, 0);

  applyCamera(ctx, pose, scale, dpr, width, height, shakeX, shakeY);
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = "rgba(255, 176, 90, 0.08)";
  fillPoints(ctx, vision);
  ctx.fillStyle = "rgba(255, 206, 140, 0.1)";
  fillPoints(ctx, near);
  drawPlayer(ctx, pose, sim, now);
  drawPath(ctx, sim, now);
  drawDanger(ctx, sim, pose);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawMap(ctx, sim, dpr, offsets);
}

function drawMap(ctx, sim, dpr, offsets) {
  if (!sim.buildings.map) return;
  const x = 18 * dpr;
  const y = 88 * dpr;
  const size = 248 * dpr;
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.fillStyle = "rgba(8, 10, 14, 0.86)";
  ctx.strokeStyle = "rgba(230, 196, 140, 0.35)";
  ctx.lineWidth = dpr;
  roundRect(ctx, x, y, size, size + 18 * dpr, 12 * dpr);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#e6c48a";
  ctx.font = `${11 * dpr}px Palatino, Georgia, serif`;
  ctx.fillText("Seen", x + 12 * dpr, y + size + 12 * dpr);

  const scale = (size / 2 - 14 * dpr) / outerRadius();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2 - 8 * dpr, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.fillStyle = "#1a2418";
  ctx.beginPath();
  ctx.arc(0, 0, R.glade, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#243322";
  ctx.beginPath();
  ctx.arc(0, 0, R.glade * 0.42, 0, Math.PI * 2);
  ctx.fill();

  for (let ring = 1; ring <= RING_COUNT; ring++) {
    const offset = offsets[ring] || 0;
    for (const cell of sim.world.cells[ring]) {
      const seen = sim.seen.has(`${ring}-${cell.lap}-${cell.sector}`);
      const worldSector = mod(cell.sector + offset, SECTORS);
      const [a0, a1] = sectorAngles(worldSector);
      const { inner, outer } = lapRadii(ring, cell.lap);
      ctx.fillStyle = seen ? floorColor(cell, ring) : "rgba(255,255,255,0.035)";
      fillAnnulus(ctx, inner, outer, a0, a1);
    }
  }

  const strokeMapWall = (wall, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width / scale;
    ctx.lineCap = "butt";
    strokeWall(ctx, wall);
  };
  for (const wall of sim.frameWalls) {
    if (!mapWallSeen(sim, wall, offsets)) continue;
    if (wall.kind === "door") strokeMapWall(wall, "#e2b07a", 1.7 * dpr);
    else if (wall.kind === "exit") strokeMapWall(wall, "#9ec0ff", 1.8 * dpr);
    else strokeMapWall(wall, "#e6ebf5", 1.45 * dpr);
  }

  const gate = polarToXY(R.glade, GATE_ANGLE);
  ctx.fillStyle = "#ffd76a";
  ctx.beginPath();
  ctx.arc(gate.x, gate.y, 7, 0, Math.PI * 2);
  ctx.fill();

  const pose = worldPose(sim.player, offsets);
  ctx.fillStyle = "#f4e7d0";
  ctx.beginPath();
  ctx.arc(pose.x, pose.y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#f4e7d0";
  ctx.lineWidth = 3 / scale;
  ctx.beginPath();
  ctx.moveTo(pose.x, pose.y);
  ctx.lineTo(pose.x + Math.cos(sim.facing) * 22, pose.y + Math.sin(sim.facing) * 22);
  ctx.stroke();
  ctx.restore();
}

function mapWallSeen(sim, wall, offsets) {
  if (wall.type === "radial") {
    const angle = wall.angle;
    const r = (wall.r0 + wall.r1) / 2;
    return cellSeenAt(sim, r, angle - 0.02, offsets) || cellSeenAt(sim, r, angle + 0.02, offsets);
  }
  const angle = (wall.a0 + wall.a1) / 2;
  return cellSeenAt(sim, wall.r - 8, angle, offsets) || cellSeenAt(sim, wall.r + 8, angle, offsets);
}

function cellSeenAt(sim, r, angle, offsets) {
  if (r < R.glade) return true;
  const point = polarToXY(r, angle);
  const pose = poseFromCartesian(point.x, point.y, offsets);
  if (!pose || pose.place !== "ring") return false;
  const lap = lapFromRadius(pose.ring, pose.r);
  const sector = Math.floor(mod(pose.angle, Math.PI * 2) / SECTOR_ANGLE) % SECTORS;
  return sim.seen.has(`${pose.ring}-${lap}-${sector}`);
}

function roundRect(ctx, x, y, w, h, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
