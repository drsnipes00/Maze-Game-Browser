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
  castRay,
  cellCenter,
  collectWalls,
  lapRadii,
  localToWorldAngle,
  mod,
  polarToXY,
  sectorAngles,
  worldPose,
} from "./world.js";
import { PLOTS, WARDEN_CONE, WARDEN_SIGHT, bagWorld, enemyPosition, sightRange } from "./sim.js";

const VIEW_SPAN = 540;
const buffers = {};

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

function applyCamera(ctx, pose, scale, dpr, width, height) {
  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (width / 2 - pose.x * scale),
    dpr * (height / 2 - pose.y * scale),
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
  if (cell.room) return ["#5c5140", "#4e4960", "#45506a", "#3c4860"][ring - 1];
  const stripe = cell.sector % 2 === 0;
  const shades = [
    ["#3e465c", "#343b4e"],
    ["#3a4458", "#313848"],
    ["#343e56", "#2c3448"],
    ["#2e3850", "#262d40"],
  ];
  return shades[ring - 1][stripe ? 0 : 1];
}

function drawBuilding(ctx, plot, rank) {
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
  const colors = {
    workshop: ["#6a4a2e", "#e2c08a"],
    lantern: ["#8a5a22", "#ffd27a"],
    trail: ["#2f6a45", "#b7e2c3"],
    map: ["#2c4570", "#c5d7ff"],
  };
  const [wall, trim] = colors[plot.id];
  ctx.fillStyle = wall;
  ctx.fillRect(-14, -12, 28, 24);
  ctx.fillStyle = trim;
  ctx.fillRect(-16, -16, 32, 8);
  if (plot.id === "lantern") {
    ctx.fillStyle = rank > 1 ? "#fff1c4" : "#ffbf6b";
    ctx.beginPath();
    ctx.arc(0, 2, rank > 1 ? 7 : 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (plot.id === "workshop") {
    ctx.fillStyle = "#3a2416";
    ctx.fillRect(-5, -2, 10, 12);
  } else if (plot.id === "map") {
    ctx.strokeStyle = trim;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-7, -2, 14, 10);
  } else if (rank > 1) {
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 2, 8, 0, Math.PI * 2);
    ctx.stroke();
    if (rank > 2) {
      ctx.beginPath();
      ctx.arc(0, 2, 12, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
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
  ];
  for (const [radius, angle] of bushes) {
    const p = polarToXY(radius, angle);
    ctx.fillStyle = "#1d5a34";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 14, 9, angle, 0, Math.PI * 2);
    ctx.fill();
  }

  const fire = polarToXY(96, Math.PI / 2);
  ctx.fillStyle = "#5e5348";
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + 0.2;
    ctx.beginPath();
    ctx.arc(fire.x + Math.cos(angle) * 16, fire.y + Math.sin(angle) * 16, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const flick = 0.82 + Math.sin(now / 90) * 0.12 + Math.sin(now / 47) * 0.08;
  ctx.fillStyle = "rgba(255, 150, 46, 0.95)";
  ctx.beginPath();
  ctx.ellipse(fire.x, fire.y - 2, 6.5, 13 * flick, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffe7b0";
  ctx.beginPath();
  ctx.ellipse(fire.x, fire.y + 1, 3.1, 7 * flick, 0, 0, Math.PI * 2);
  ctx.fill();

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
  for (const plot of PLOTS) drawBuilding(ctx, plot, sim.buildings[plot.id]);
}

function drawFloors(ctx, sim) {
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    const offset = sim.offsets[ring];
    for (const cell of sim.world.cells[ring]) {
      const worldSector = (cell.sector + offset) % SECTORS;
      const [a0, a1] = sectorAngles(worldSector);
      const { inner, outer } = lapRadii(ring, cell.lap);
      ctx.fillStyle = floorColor(cell, ring);
      fillAnnulus(ctx, inner, outer, a0, a1);
    }
  }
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

function drawItems(ctx, sim, now) {
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of sim.world.cells[ring]) {
      if (!cell.sap && !cell.stone && !cell.relic && !cell.key) continue;
      const center = cellCenter(ring, cell.lap, cell.sector, sim.offsets[ring]);
      const bob = Math.sin(now / 280 + cell.sector + ring) * 3;
      const x = center.x + Math.cos(center.angle) * bob;
      const y = center.y + Math.sin(center.angle) * bob;
      if (cell.sap) {
        ctx.fillStyle = "#79e6a4";
        ctx.beginPath();
        ctx.ellipse(x - 7, y, 5, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (cell.stone) {
        ctx.fillStyle = "#9aafc6";
        ctx.beginPath();
        ctx.arc(x + (cell.sap ? 7 : 0), y + 1, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (cell.relic) {
        ctx.fillStyle = "#e6c15a";
        ctx.beginPath();
        ctx.moveTo(x, y - 8);
        ctx.lineTo(x + 6, y);
        ctx.lineTo(x, y + 8);
        ctx.lineTo(x - 6, y);
        ctx.closePath();
        ctx.fill();
      }
      if (cell.key) {
        ctx.fillStyle = "#ffd76a";
        ctx.beginPath();
        ctx.arc(x - 4, y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x, y - 1.6, 12, 3.2);
        ctx.fillRect(x + 7, y - 1.6, 2.4, 6);
      }
    }
  }

  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (const cell of sim.world.cells[ring]) {
      if (!cell.hazard || cell.hazardSprung) continue;
      const center = cellCenter(ring, cell.lap, cell.sector, sim.offsets[ring]);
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

  for (const trap of sim.traps) {
    const angle = trap.ring ? localToWorldAngle(trap.angle, sim.offsets[trap.ring] || 0) : trap.angle;
    const spot = polarToXY(trap.r, angle);
    ctx.strokeStyle = "#d7dde8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(spot.x - 4, spot.y, 4, Math.PI, 0);
    ctx.arc(spot.x + 4, spot.y, 4, Math.PI, 0);
    ctx.stroke();
  }

  if (sim.lure && now < sim.lure.until) {
    const angle = localToWorldAngle(sim.lure.angle, sim.offsets[sim.lure.ring] || 0);
    const spot = polarToXY(sim.lure.r, angle);
    ctx.strokeStyle = "rgba(240, 208, 120, 0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 11 + Math.sin(now / 120) * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#f0d078";
    ctx.beginPath();
    ctx.arc(spot.x, spot.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const bag of sim.bags) {
    const spot = bagWorld(bag, sim.offsets);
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
  const pulse = stunned ? 0.2 : 0.55 + Math.sin(now / 140) * 0.45;
  ctx.fillStyle = stunned
    ? "rgba(150, 170, 190, 0.35)"
    : `rgba(180, 32, 48, ${0.25 + pulse * 0.2})`;
  ctx.beginPath();
  ctx.arc(foe.x, foe.y, ENEMY_RADIUS + 8 + pulse * 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = stunned ? "#8d97a6" : "#9f2030";
  ctx.beginPath();
  ctx.arc(foe.x, foe.y, ENEMY_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  if (!stunned && now < sim.enemy.strikeUntil) {
    ctx.strokeStyle = "rgba(255, 80, 90, 0.9)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(foe.x, foe.y, ENEMY_RADIUS + 16, facing - 0.9, facing + 0.9);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffd0d4";
  ctx.beginPath();
  ctx.arc(foe.x + Math.cos(facing) * 4 - Math.sin(facing) * 3, foe.y + Math.sin(facing) * 4 + Math.cos(facing) * 3, 1.7, 0, Math.PI * 2);
  ctx.arc(foe.x + Math.cos(facing) * 4 + Math.sin(facing) * 3, foe.y + Math.sin(facing) * 4 - Math.cos(facing) * 3, 1.7, 0, Math.PI * 2);
  ctx.fill();
}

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
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  ctx.fill();

  if (sim.player.place === "glade") {
    ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
    ctx.beginPath();
    ctx.arc(0, 0, R.glade - 6, 0, Math.PI * 2);
    ctx.fill();
  }
  return points;
}

function drawPlayer(ctx, pose, sim, now) {
  const blink = now < sim.invulnUntil && Math.sin(now / 70) > 0;
  const radius = sim.hiding ? 7 : PLAYER_RADIUS;
  ctx.globalAlpha = blink ? 0.35 : 1;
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
  ctx.globalAlpha = 1;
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
  if (!sim.frameWalls.length) {
    sim.frameWalls = collectWalls(sim.world, sim.offsets, sim.open);
  }
  const pose = worldPose(sim.player, sim.offsets);
  const scale = cameraScale(width, height);
  const scene = buffer("scene", bw, bh);
  const mask = buffer("mask", bw, bh);
  const sceneCtx = scene.getContext("2d");
  const maskCtx = mask.getContext("2d");
  sceneCtx.setTransform(1, 0, 0, 1, 0, 0);
  sceneCtx.clearRect(0, 0, bw, bh);
  maskCtx.setTransform(1, 0, 0, 1, 0, 0);
  maskCtx.clearRect(0, 0, bw, bh);

  applyCamera(sceneCtx, pose, scale, dpr, width, height);
  drawGlade(sceneCtx, sim, now);
  drawFloors(sceneCtx, sim);
  drawWalls(sceneCtx, sim.frameWalls);
  drawItems(sceneCtx, sim, now);
  drawWardenCone(sceneCtx, sim);
  drawEnemy(sceneCtx, sim, now);

  applyCamera(maskCtx, pose, scale, dpr, width, height);
  const vision = drawMask(maskCtx, sim, pose);

  sceneCtx.setTransform(1, 0, 0, 1, 0, 0);
  sceneCtx.globalCompositeOperation = "destination-in";
  sceneCtx.drawImage(mask, 0, 0);
  sceneCtx.globalCompositeOperation = "source-over";

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#07080c";
  ctx.fillRect(0, 0, bw, bh);
  ctx.drawImage(scene, 0, 0);

  applyCamera(ctx, pose, scale, dpr, width, height);
  ctx.fillStyle = "rgba(255, 176, 90, 0.08)";
  ctx.beginPath();
  ctx.moveTo(vision[0].x, vision[0].y);
  for (let i = 1; i < vision.length; i++) ctx.lineTo(vision[i].x, vision[i].y);
  ctx.closePath();
  ctx.fill();
  drawPlayer(ctx, pose, sim, now);
  drawPath(ctx, sim, now);
  drawDanger(ctx, sim, pose);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawMap(ctx, sim, dpr);
}

function drawMap(ctx, sim, dpr) {
  if (!sim.buildings.map) return;
  const x = 18 * dpr;
  const y = 88 * dpr;
  const size = 200 * dpr;
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.fillStyle = "rgba(8, 10, 14, 0.82)";
  ctx.strokeStyle = "rgba(230, 196, 140, 0.35)";
  ctx.lineWidth = dpr;
  roundRect(ctx, x, y, size, size + 18 * dpr, 12 * dpr);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#e6c48a";
  ctx.font = `${11 * dpr}px Palatino, Georgia, serif`;
  ctx.fillText("Seen", x + 12 * dpr, y + size + 12 * dpr);

  const hole = 8 * dpr;
  const gap = 3 * dpr;
  const usable = size / 2 - 16 * dpr - hole - gap * (RING_COUNT - 1);
  const band = usable / (RING_COUNT * LAPS);
  for (let ring = 1; ring <= RING_COUNT; ring++) {
    for (let lap = 0; lap < LAPS; lap++) {
      const inner = hole + (ring - 1) * (LAPS * band + gap) + lap * band;
      const outer = inner + band - dpr * 0.4;
      for (let sector = 0; sector < SECTORS; sector++) {
        const seen = sim.seen.has(`${ring}-${lap}-${sector}`);
        const a0 = -Math.PI / 2 - SECTOR_ANGLE / 2 + sector * SECTOR_ANGLE;
        ctx.fillStyle = seen ? `hsl(214, 28%, ${38 + ring * 7}%)` : "rgba(255,255,255,0.045)";
        fillAnnulusAt(ctx, cx, cy, inner, outer, a0, a0 + SECTOR_ANGLE);
      }
    }
  }
  const gate = mod(-sim.offsets[1], SECTORS);
  const gateAngle = -Math.PI / 2 + gate * SECTOR_ANGLE;
  ctx.fillStyle = "#ffd76a";
  ctx.beginPath();
  ctx.arc(cx + Math.cos(gateAngle) * hole * 0.55, cy + Math.sin(gateAngle) * hole * 0.55, 3 * dpr, 0, Math.PI * 2);
  ctx.fill();
  if (sim.player.place === "ring") {
    const mapAngle = -Math.PI / 2 - SECTOR_ANGLE / 2 + sim.player.angle;
    const lap = lapFromRadius(sim.player.ring, sim.player.r);
    const inner = hole + (sim.player.ring - 1) * (LAPS * band + gap) + lap * band;
    const radius = inner + band / 2;
    ctx.fillStyle = "#f4e7d0";
    ctx.beginPath();
    ctx.arc(cx + Math.cos(mapAngle) * radius, cy + Math.sin(mapAngle) * radius, 2.6 * dpr, 0, Math.PI * 2);
    ctx.fill();
  }
}

function fillAnnulusAt(ctx, cx, cy, r0, r1, a0, a1) {
  ctx.beginPath();
  ctx.arc(cx, cy, r1, a0, a1, false);
  ctx.arc(cx, cy, Math.max(r0, 0.5), a1, a0, true);
  ctx.closePath();
  ctx.fill();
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
