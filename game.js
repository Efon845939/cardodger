const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const scoreEl = document.getElementById("score");
const bestScoreEl = document.getElementById("best-score");
const speedEl = document.getElementById("speed-display");
const rearWarningEl = document.getElementById("rear-warning");
const rearWarningTextEl = document.getElementById("rear-warning-text");
const rearWarningArrowEl = document.getElementById("rear-warning-arrow");
const powerupBadgeEl = document.getElementById("powerup-badge");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlay-title");
const overlayMessage = document.getElementById("overlay-message");
const startBtn = document.getElementById("start-btn");
const muteBtn = document.getElementById("mute-btn");

const STORAGE_KEY = "car_dodger_3d_best_score";

// TODO (minor fix): Tweak these settings by hand (fog, speed, colors, lane width)
const CONFIG = {
  laneWidth: 3.4,
  fov: 420,
  cameraHeight: 2.9,
  horizonRatio: 0.36,
  maxDrawDistance: 130,
  fogStart: 38,
  baseSpeed: 32,
  maxSpeed: 68,
  playerColor: "#38bdf8",
  oncomingCarColor: "#f43f5e",
  rearCarColor: "#f97316",
  obstacleColor: "#eab308",
  rampColor: "#22c55e",
  shieldDuration: 6,
  boostDuration: 4,
};

const LANES = [-CONFIG.laneWidth, 0, CONFIG.laneWidth];

const state = {
  running: false,
  score: 0,
  bestScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
  speed: CONFIG.baseSpeed,
  muted: false,
  targetLane: 1,
  playerX: 0,
  playerY: 0,
  playerVy: 0,
  roadScroll: 0,
  shieldTimer: 0,
  boostTimer: 0,
  spawnTimer: 0,
  rearTimer: 2.8,
  propTimer: 1.4,
  lastTime: 0,
  entities: [],
  // TODO (my code): Add state for lives, combo multiplier, or headlights toggle
};

bestScoreEl.textContent = state.bestScore;

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
resizeCanvas();
window.addEventListener("resize", resizeCanvas);

// --- Web Audio API retro sound effects (no external files) ---
let audioCtx = null;
function playBeep(freq, duration = 0.09, type = "square") {
  if (state.muted) return;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioCtx = new AudioContextClass();
  }
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

// --- Pure Math 3D -> 2D Perspective Projection ---
// Camera is behind and slightly above the player car, looking down the -Z highway
function project(worldX, worldY, worldZ) {
  const dz = Math.max(0.5, worldZ);
  const scale = CONFIG.fov / dz;
  const horizonY = canvas.height * CONFIG.horizonRatio;
  const camX = state.playerX * 0.55;
  const camY = CONFIG.cameraHeight + state.playerY * 0.5;
  return {
    x: canvas.width / 2 + (worldX - camX) * scale,
    y: horizonY + (camY - worldY) * scale,
    scale,
  };
}

function fogAlpha(z) {
  if (z <= CONFIG.fogStart) return 1;
  return Math.max(0, 1 - (z - CONFIG.fogStart) / (CONFIG.maxDrawDistance - CONFIG.fogStart));
}

function spawnTrafficCar(fromRear = false) {
  const lane = Math.floor(Math.random() * 3);
  state.entities.push({
    type: fromRear ? "rearCar" : "oncomingCar",
    lane,
    x: LANES[lane],
    z: fromRear ? -6 : CONFIG.maxDrawDistance,
    halfW: 0.9,
    halfD: 2.0,
    height: 1.4,
    speed: fromRear ? state.speed + 16 : state.speed + 18 + Math.random() * 10,
  });
}

function spawnRoadProp() {
  const lane = Math.floor(Math.random() * 3);
  const roll = Math.random();

  if (roll < 0.42) {
    state.entities.push({
      type: "obstacle",
      lane,
      x: LANES[lane],
      z: CONFIG.maxDrawDistance,
      halfW: 1.0,
      halfD: 0.8,
      height: 1.0,
    });
  } else if (roll < 0.72) {
    state.entities.push({
      type: "ramp",
      lane,
      x: LANES[lane],
      z: CONFIG.maxDrawDistance,
      halfW: 1.15,
      halfD: 2.4,
      height: 0.8,
      triggered: false,
    });
  } else {
    state.entities.push({
      type: Math.random() < 0.55 ? "shield" : "boost",
      lane,
      x: LANES[lane],
      z: CONFIG.maxDrawDistance,
      halfW: 0.75,
      halfD: 0.75,
      height: 1.5,
    });
  }
  // TODO (my code): Add coin collectibles or new power-up types here
}

function resetGame() {
  state.running = true;
  state.score = 0;
  state.speed = CONFIG.baseSpeed;
  state.targetLane = 1;
  state.playerX = LANES[1];
  state.playerY = 0;
  state.playerVy = 0;
  state.shieldTimer = 0;
  state.boostTimer = 0;
  state.spawnTimer = 0.5;
  state.rearTimer = 3.2;
  state.propTimer = 1.6;
  state.entities = [];
  rearWarningEl.classList.add("hidden");
  powerupBadgeEl.classList.add("hidden");
  overlay.classList.add("hidden");
  state.lastTime = performance.now();
  requestAnimationFrame(loop);
}

function gameOver() {
  state.running = false;
  playBeep(140, 0.3, "sawtooth");
  rearWarningEl.classList.add("hidden");

  const finalScore = Math.floor(state.score);
  if (finalScore > state.bestScore) {
    state.bestScore = finalScore;
    localStorage.setItem(STORAGE_KEY, String(state.bestScore));
    bestScoreEl.textContent = state.bestScore;
  }

  overlayTitle.textContent = "CRASHED!";
  overlayMessage.innerHTML = `Score: <strong>${finalScore}</strong><br />Best: <strong>${state.bestScore}</strong>`;
  startBtn.textContent = "RACE AGAIN";
  overlay.classList.remove("hidden");
}

function updateRearWarning() {
  let nearestRear = null;
  for (const e of state.entities) {
    if (e.type === "rearCar" && e.z < 7) {
      if (!nearestRear || e.z > nearestRear.z) nearestRear = e;
    }
  }

  if (!nearestRear) {
    rearWarningEl.classList.add("hidden");
    return;
  }

  const lanePos = project(LANES[nearestRear.lane], 0, 4.5);
  const clampedX = Math.max(110, Math.min(canvas.width - 110, lanePos.x));
  rearWarningEl.style.left = `${clampedX}px`;
  rearWarningTextEl.textContent = "CAR BEHIND!";
  rearWarningArrowEl.textContent = "▼";
  rearWarningEl.classList.remove("hidden");
}

function update(dt) {
  const boostBonus = state.boostTimer > 0 ? 18 : 0;
  state.speed = Math.min(CONFIG.maxSpeed, CONFIG.baseSpeed + state.score * 0.04) + boostBonus;
  state.score += dt * (state.speed * 0.35);
  state.roadScroll = (state.roadScroll + state.speed * dt) % 10;

  scoreEl.textContent = Math.floor(state.score);
  speedEl.textContent = Math.round(state.speed * 2.5);

  if (state.shieldTimer > 0) state.shieldTimer -= dt;
  if (state.boostTimer > 0) state.boostTimer -= dt;

  if (state.shieldTimer > 0 || state.boostTimer > 0) {
    powerupBadgeEl.textContent =
      state.shieldTimer > 0 ? "SHIELD ACTIVE" : "NITRO BOOST!";
    powerupBadgeEl.classList.remove("hidden");
  } else {
    powerupBadgeEl.classList.add("hidden");
  }

  // Smooth lane switching & ramp jump physics
  const targetX = LANES[state.targetLane];
  state.playerX += (targetX - state.playerX) * Math.min(1, dt * 14);

  if (state.playerY > 0 || state.playerVy > 0) {
    state.playerVy -= 26 * dt;
    state.playerY += state.playerVy * dt;
    if (state.playerY <= 0) {
      state.playerY = 0;
      state.playerVy = 0;
    }
  }

  // Spawners
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnTrafficCar(false);
    state.spawnTimer = Math.max(0.45, 1.2 - state.score * 0.0012);
  }

  state.rearTimer -= dt;
  if (state.rearTimer <= 0) {
    spawnTrafficCar(true);
    state.rearTimer = 4.2 + Math.random() * 3.0;
  }

  state.propTimer -= dt;
  if (state.propTimer <= 0) {
    spawnRoadProp();
    state.propTimer = 1.5 + Math.random() * 1.4;
  }

  // Player sits at z = 9 in front of camera (camera is at z = 0)
  const playerZ = 9;

  for (let i = state.entities.length - 1; i >= 0; i--) {
    const e = state.entities[i];
    if (e.type === "rearCar") {
      e.z += (e.speed - state.speed) * dt;
    } else if (e.type === "oncomingCar") {
      e.z -= e.speed * dt;
    } else {
      e.z -= state.speed * dt;
    }

    const dx = Math.abs(state.playerX - e.x);
    const dz = Math.abs(playerZ - e.z);
    if (dx < 0.85 + e.halfW && dz < 1.6 + e.halfD) {
      if (e.type === "ramp" && !e.triggered && state.playerY < 0.8) {
        e.triggered = true;
        state.playerVy = 11.5;
        playBeep(520, 0.14, "triangle");
      } else if (e.type === "shield") {
        state.shieldTimer = CONFIG.shieldDuration;
        playBeep(780, 0.12, "sine");
        state.entities.splice(i, 1);
        continue;
      } else if (e.type === "boost") {
        state.boostTimer = CONFIG.boostDuration;
        playBeep(960, 0.12, "sine");
        state.entities.splice(i, 1);
        continue;
      } else if (
        (e.type === "oncomingCar" || e.type === "rearCar" || e.type === "obstacle") &&
        state.playerY < e.height
      ) {
        if (state.shieldTimer > 0) {
          state.shieldTimer = 0;
          playBeep(300, 0.15, "square");
          state.entities.splice(i, 1);
          continue;
        }
        // TODO (my code): Subtract a life here instead of instant gameOver()
        gameOver();
        return;
      }
    }

    if (e.z < -12 || e.z > CONFIG.maxDrawDistance + 10) {
      state.entities.splice(i, 1);
    }
  }

  updateRearWarning();
}

// --- 3D Road & Entity Rendering ---
function drawRoad() {
  const horizonY = canvas.height * CONFIG.horizonRatio;

  // Dark foggy night sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  skyGrad.addColorStop(0, "#02040a");
  skyGrad.addColorStop(1, "#0b1324");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, canvas.width, horizonY);

  // Dark ground
  ctx.fillStyle = "#060912";
  ctx.fillRect(0, horizonY, canvas.width, canvas.height - horizonY);

  // 3-lane highway trapezoid in 3D perspective
  const halfRoad = CONFIG.laneWidth * 1.65;
  const nearL = project(-halfRoad, 0, 2);
  const nearR = project(halfRoad, 0, 2);
  const farL = project(-halfRoad, 0, CONFIG.maxDrawDistance);
  const farR = project(halfRoad, 0, CONFIG.maxDrawDistance);

  const roadGrad = ctx.createLinearGradient(0, horizonY, 0, canvas.height);
  roadGrad.addColorStop(0, "#0b1324");
  roadGrad.addColorStop(0.4, "#111827");
  roadGrad.addColorStop(1, "#172033");
  ctx.fillStyle = roadGrad;
  ctx.beginPath();
  ctx.moveTo(farL.x, farL.y);
  ctx.lineTo(farR.x, farR.y);
  ctx.lineTo(nearR.x, nearR.y);
  ctx.lineTo(nearL.x, nearL.y);
  ctx.closePath();
  ctx.fill();

  // Road shoulders
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(farL.x, farL.y);
  ctx.lineTo(nearL.x, nearL.y);
  ctx.moveTo(farR.x, farR.y);
  ctx.lineTo(nearR.x, nearR.y);
  ctx.stroke();

  // Highlight lane if a car is approaching from behind
  for (const e of state.entities) {
    if (e.type === "rearCar" && e.z < 7) {
      const halfLane = CONFIG.laneWidth * 0.46;
      const nL = project(LANES[e.lane] - halfLane, 0, 2);
      const nR = project(LANES[e.lane] + halfLane, 0, 2);
      const fL = project(LANES[e.lane] - halfLane, 0, 28);
      const fR = project(LANES[e.lane] + halfLane, 0, 28);
      ctx.fillStyle = "rgba(244, 63, 94, 0.22)";
      ctx.beginPath();
      ctx.moveTo(fL.x, fL.y);
      ctx.lineTo(fR.x, fR.y);
      ctx.lineTo(nR.x, nR.y);
      ctx.lineTo(nL.x, nL.y);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Dashed lane lines
  for (let z = 3; z < CONFIG.maxDrawDistance; z += 10) {
    const z1 = z - state.roadScroll;
    const z2 = z1 + 4.5;
    if (z2 < 2) continue;
    const alpha = fogAlpha(z1) * 0.45;
    ctx.strokeStyle = `rgba(203, 213, 225, ${alpha})`;
    for (const divX of [-CONFIG.laneWidth / 2, CONFIG.laneWidth / 2]) {
      const p1 = project(divX, 0, Math.max(2, z1));
      const p2 = project(divX, 0, Math.max(2, z2));
      ctx.lineWidth = Math.max(1, p1.scale * 0.05);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
  }
}

function draw3DCar(x, y, z, color, isPlayer = false, isOncoming = false) {
  const p = project(x, y, z);
  const w = 1.9 * p.scale;
  const h = 1.15 * p.scale;
  const topW = w * 0.72;
  const roofH = h * 0.48;

  ctx.save();
  ctx.globalAlpha = isPlayer ? 1 : fogAlpha(z);

  // Shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  const ground = project(x, 0, z);
  ctx.fillRect(ground.x - w * 0.55, ground.y - h * 0.1, w * 1.1, h * 0.22);

  // Car body
  ctx.fillStyle = color;
  ctx.fillRect(p.x - w / 2, p.y - h, w, h * 0.62);

  // Cabin / roof
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(p.x - topW / 2, p.y - h - roofH * 0.75, topW, roofH);

  // Headlights (yellow) or Taillights (red)
  ctx.fillStyle = isOncoming ? "#fef08a" : "#ef4444";
  const lightW = w * 0.18;
  const lightH = h * 0.16;
  ctx.fillRect(p.x - w * 0.42, p.y - h * 0.65, lightW, lightH);
  ctx.fillRect(p.x + w * 0.24, p.y - h * 0.65, lightW, lightH);

  // Player shield bubble
  if (isPlayer && state.shieldTimer > 0) {
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y - h * 0.6, w * 0.78, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function drawEntity(e) {
  if (e.z < 1.5) return;
  const p = project(e.x, 0, e.z);
  const alpha = fogAlpha(e.z);
  if (alpha <= 0.02) return;

  if (e.type === "oncomingCar") {
    draw3DCar(e.x, 0, e.z, CONFIG.oncomingCarColor, false, true);
    return;
  }
  if (e.type === "rearCar") {
    draw3DCar(e.x, 0, e.z, CONFIG.rearCarColor, false, false);
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;

  if (e.type === "obstacle") {
    const w = 2.1 * p.scale;
    const h = 1.0 * p.scale;
    ctx.fillStyle = CONFIG.obstacleColor;
    ctx.fillRect(p.x - w / 2, p.y - h, w, h);
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(p.x - w / 2, p.y - h * 0.6, w, h * 0.2);
  } else if (e.type === "ramp") {
    const w = 2.2 * p.scale;
    const h = 0.75 * p.scale;
    ctx.fillStyle = CONFIG.rampColor;
    ctx.beginPath();
    ctx.moveTo(p.x - w / 2, p.y);
    ctx.lineTo(p.x + w / 2, p.y);
    ctx.lineTo(p.x + w * 0.35, p.y - h);
    ctx.lineTo(p.x - w * 0.35, p.y - h);
    ctx.closePath();
    ctx.fill();
  } else if (e.type === "shield" || e.type === "boost") {
    const r = 0.55 * p.scale;
    ctx.fillStyle = e.type === "shield" ? "#38bdf8" : "#a855f7";
    ctx.beginPath();
    ctx.arc(p.x, p.y - r * 1.4, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function draw() {
  drawRoad();

  // Sort far-to-near (painter's algorithm) so 3D depth overlaps properly
  const sorted = [...state.entities].sort((a, b) => b.z - a.z);
  let playerDrawn = false;
  const playerZ = 9;

  for (const e of sorted) {
    if (!playerDrawn && e.z < playerZ) {
      draw3DCar(state.playerX, state.playerY, playerZ, CONFIG.playerColor, true, false);
      playerDrawn = true;
    }
    drawEntity(e);
  }
  if (!playerDrawn) {
    draw3DCar(state.playerX, state.playerY, playerZ, CONFIG.playerColor, true, false);
  }
}

function loop(now) {
  if (!state.running) return;
  const dt = Math.min(0.05, (now - state.lastTime) / 1000);
  state.lastTime = now;
  update(dt);
  draw();
  if (state.running) requestAnimationFrame(loop);
}

// --- Controls ---
function moveLane(dir) {
  state.targetLane = Math.max(0, Math.min(2, state.targetLane + dir));
}

window.addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") moveLane(-1);
  if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") moveLane(1);
  if (e.key === "r" || e.key === "R") resetGame();
  if (e.key === " " && !state.running) resetGame();
  // TODO (my code): Add manual jump or nitro key here
});

window.addEventListener("touchstart", (e) => {
  if (!state.running) return;
  const x = e.touches[0].clientX;
  moveLane(x < window.innerWidth / 2 ? -1 : 1);
});

startBtn.addEventListener("click", resetGame);

muteBtn.addEventListener("click", () => {
  state.muted = !state.muted;
  muteBtn.textContent = state.muted ? "SOUND: OFF" : "SOUND: ON";
});

// Initial static render
draw();
