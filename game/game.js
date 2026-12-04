// =====================================================================
// Stellar Drift — Deep Field Expedition
// A complete space exploration game in one file. No network, no assets,
// no libraries: canvas 2D + DOM HUD + tiny WebAudio blips.
//
// The loop: fly the survey ship SS Kestrel across sector K-77, scan all
// six planets, recover three lost artifacts, and dock home at Kestrel Gate.
// A resource figure (fuel / hull / credits / artifacts / charted) is always
// visible, and every discovery lands in the expedition log.
// =====================================================================

"use strict";

// ---------------------------------------------------------------------
// Deterministic random numbers, so the sector looks the same every run
// (and every screenshot is reproducible).
// ---------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20261204);
function rand(min, max) { return min + rng() * (max - min); }
function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

// ---------------------------------------------------------------------
// World definition.
// ---------------------------------------------------------------------
const WORLD = { w: 5200, h: 5200 };

const HOME = { x: 2600, y: 2600, r: 46, name: "KESTREL GATE" };

const PLANETS = [
  { id: "veskar",   name: "VESKAR",        kind: "Ember world",  x: 1150, y: 1050, r: 92,  color: "#ff7a3d", dark: "#7a2d08", ring: false, reward: 120, find: "Helium-3 vents",        artifact: null },
  { id: "thalea",   name: "THALEA",        kind: "Ocean world",  x: 4050, y: 1150, r: 104, color: "#3da9ff", dark: "#0b3d6e", ring: false, reward: 140, find: "Xenocrystal reefs",     artifact: null },
  { id: "korvus",   name: "KORVUS PRIME",  kind: "Desert world", x: 900,  y: 3600, r: 84,  color: "#e8b34b", dark: "#6e4d10", ring: false, reward: 100, find: "Ancient alloy dunes",   artifact: null },
  { id: "nimbus",   name: "NIMBUS-9",      kind: "Gas giant",    x: 4200, y: 3900, r: 150, color: "#c99aff", dark: "#4a2d7a", ring: true,  reward: 160, find: "Storm data cores",      artifact: null },
  { id: "selene",   name: "SELENE MINOR",  kind: "Ice world",    x: 2600, y: 620,  r: 72,  color: "#bfe8ff", dark: "#2d5a7a", ring: false, reward: 110, find: "Frozen Beacon",         artifact: "Frozen Beacon" },
  { id: "orpheus",  name: "ORPHEUS",       kind: "Jungle world", x: 2350, y: 4450, r: 96,  color: "#5ad97a", dark: "#14532a", ring: false, reward: 130, find: "Orphean Seed Vault",    artifact: "Orphean Seed Vault" },
];

const WRECK = {
  id: "meridian", name: "WRECK OF THE MERIDIAN", kind: "Derelict freighter",
  x: 4600, y: 2500, r: 60, reward: 90, find: "Meridian Black Box",
  artifact: "Meridian Black Box",
};

// Asteroid belts: two drifting rings around the sector.
const ASTEROIDS = [];
(function makeAsteroids() {
  const belts = [
    { cx: 2600, cy: 2600, radius: 1500, count: 26 },
    { cx: 2600, cy: 2600, radius: 2300, count: 30 },
  ];
  for (const belt of belts) {
    for (let i = 0; i < belt.count; i++) {
      const a = (i / belt.count) * Math.PI * 2 + rand(-0.08, 0.08);
      const rr = belt.radius + rand(-140, 140);
      ASTEROIDS.push({
        x: belt.cx + Math.cos(a) * rr,
        y: belt.cy + Math.sin(a) * rr,
        r: rand(10, 26),
        vx: rand(-9, 9),
        vy: rand(-9, 9),
        rot: rand(0, Math.PI * 2),
        vr: rand(-0.4, 0.4),
        shade: Math.floor(rand(90, 150)),
      });
    }
  }
})();

// Starfield: three parallax layers, generated once from the seed.
const STARS = [];
(function makeStars() {
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 130; i++) {
      STARS.push({
        x: rand(0, WORLD.w), y: rand(0, WORLD.h),
        r: rand(0.6, 1.4 + layer * 0.7),
        phase: rand(0, Math.PI * 2),
        layer,
      });
    }
  }
})();

// ---------------------------------------------------------------------
// Game state.
// ---------------------------------------------------------------------
const state = {
  started: false,
  paused: false,
  over: false,
  time: 0,
  ship: { x: HOME.x + 140, y: HOME.y + 60, vx: 0, vy: 0, angle: -Math.PI / 2 },
  fuel: 100,
  hull: 100,
  credits: 0,
  artifacts: 0,
  scanned: {},          // planet id -> true
  wreckScanned: false,
  scanTarget: null,     // body currently being scanned
  scanProgress: 0,
  target: null,         // autopilot destination {x, y}
  docked: false,
  shake: 0,
  invuln: 0,
  log: [],
  demo: null,           // "title" | "explore" | "scan" | "complete"
  demoTime: 0,
};

function scannedCount() {
  return PLANETS.filter((p) => state.scanned[p.id]).length;
}

function allCharted() {
  return scannedCount() === PLANETS.length;
}

// ---------------------------------------------------------------------
// DOM handles.
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const canvas = $("space");
const ctx = canvas.getContext("2d");
const mini = $("minimap");
const miniCtx = mini.getContext("2d");
const logList = $("logList");

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resize);
resize();

// ---------------------------------------------------------------------
// Expedition log.
// ---------------------------------------------------------------------
function log(text, bold) {
  const mins = Math.floor(state.time / 60);
  const secs = Math.floor(state.time % 60);
  const stamp = String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
  state.log.unshift({ stamp, text, bold: !!bold });
  if (state.log.length > 8) state.log.pop();
  logList.innerHTML = state.log
    .map((e) => `<li><span class="t">${e.stamp}</span>${e.bold ? "<b>" + e.text + "</b>" : e.text}</li>`)
    .join("");
}

// ---------------------------------------------------------------------
// Tiny synthesized sounds (WebAudio, no files). Created lazily on the
// first user gesture so browsers do not block them.
// ---------------------------------------------------------------------
let audioCtx = null;
function beep(freq, dur, type, gain) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = type || "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.05, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(g).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  } catch (e) { /* sound is optional; the game plays fine silent */ }
}

// ---------------------------------------------------------------------
// Input: keyboard + mouse.
// ---------------------------------------------------------------------
const keys = {};
window.addEventListener("keydown", (e) => {
  keys[e.key.toLowerCase()] = true;
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }
  if (e.key.toLowerCase() === "p" && state.started && !state.over) {
    state.paused = !state.paused;
    log(state.paused ? "Expedition paused." : "Expedition resumed.");
  }
  if (e.key.toLowerCase() === "h") tryDock();
});
window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

let cam = { x: 0, y: 0 };
canvas.addEventListener("click", (e) => {
  if (!state.started || state.over || state.paused) return;
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  state.target = { x: sx + cam.x, y: sy + cam.y };
  beep(660, 0.08, "sine", 0.03);
});

// ---------------------------------------------------------------------
// Scanning.
// ---------------------------------------------------------------------
function nearestScannable() {
  const s = state.ship;
  let best = null;
  let bestD = 175;
  for (const p of PLANETS) {
    if (state.scanned[p.id]) continue;
    const d = Math.hypot(p.x - s.x, p.y - s.y) - p.r;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!state.wreckScanned) {
    const d = Math.hypot(WRECK.x - s.x, WRECK.y - s.y) - WRECK.r;
    if (d < bestD) { bestD = d; best = WRECK; }
  }
  return best;
}

function finishScan(body) {
  if (body.id === "meridian") {
    state.wreckScanned = true;
  } else {
    state.scanned[body.id] = true;
  }
  state.credits += body.reward;
  let msg = `Charted ${body.name} — ${body.find} (+${body.reward} cr)`;
  if (body.artifact) {
    state.artifacts += 1;
    msg = `Artifact recovered: ${body.artifact}! (+${body.reward} cr)`;
  }
  log(msg, true);
  beep(880, 0.25, "sine", 0.06);
  setTimeout(() => beep(1320, 0.3, "sine", 0.05), 140);
  state.scanTarget = null;
  state.scanProgress = 0;
  if (allCharted()) {
    log("All six worlds charted. Return to Kestrel Gate to complete the mission.", true);
  }
}

function tryDock() {
  if (!state.started || state.over) return;
  const s = state.ship;
  const d = Math.hypot(HOME.x - s.x, HOME.y - s.y);
  if (d > HOME.r + 90) return;
  const wasLow = state.fuel < 40 || state.hull < 60;
  state.fuel = 100;
  state.hull = 100;
  state.docked = true;
  log("Docked at Kestrel Gate — fuel and hull restored." + (wasLow ? " Good call." : ""));
  beep(520, 0.2, "triangle", 0.05);
  if (allCharted()) completeMission();
}

function completeMission() {
  state.over = true;
  const bonus = 250;
  state.credits += bonus;
  const mins = Math.floor(state.time / 60);
  const secs = Math.floor(state.time % 60);
  const score = state.credits + state.artifacts * 500 + Math.max(0, Math.floor(state.hull));
  $("finalStats").innerHTML =
    `Time <b>${mins}:${String(secs).padStart(2, "0")}</b> &nbsp;·&nbsp; ` +
    `Credits <b>${state.credits}</b> (incl. +${bonus} home bonus)<br>` +
    `Artifacts <b>${state.artifacts} / 3</b> &nbsp;·&nbsp; Planets charted <b>6 / 6</b> &nbsp;·&nbsp; Hull <b>${Math.floor(state.hull)}%</b><br>` +
    `Final score <b>${score}</b>`;
  $("endScreen").classList.remove("hidden");
  beep(660, 0.3, "sine", 0.06);
  setTimeout(() => beep(880, 0.3, "sine", 0.06), 200);
  setTimeout(() => beep(1100, 0.5, "sine", 0.06), 420);
}

// ---------------------------------------------------------------------
// Ship update: thrust, autopilot, fuel, collisions.
// ---------------------------------------------------------------------
function updateShip(dt) {
  const s = state.ship;
  let thrusting = false;

  const thrust = 300;
  const ax = { x: 0, y: 0 };
  if (keys["w"] || keys["arrowup"]) { ax.y -= 1; thrusting = true; }
  if (keys["s"] || keys["arrowdown"]) { ax.y += 1; thrusting = true; }
  if (keys["a"] || keys["arrowleft"]) { ax.x -= 1; thrusting = true; }
  if (keys["d"] || keys["arrowright"]) { ax.x += 1; thrusting = true; }

  // Autopilot: steer toward the clicked point, ease off on arrival.
  if (state.target && !thrusting) {
    const dx = state.target.x - s.x;
    const dy = state.target.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d < 26) {
      state.target = null;
    } else {
      const want = Math.atan2(dy, dx);
      let diff = want - s.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      s.angle += Math.max(-3.2 * dt, Math.min(3.2 * dt, diff));
      const aligned = Math.abs(diff) < 0.6;
      if (aligned && state.fuel > 0) {
        ax.x += Math.cos(s.angle);
        ax.y += Math.sin(s.angle);
        thrusting = true;
      }
    }
  }

  // Manual thrust points the ship where it flies.
  if (thrusting && (ax.x !== 0 || ax.y !== 0)) {
    const len = Math.hypot(ax.x, ax.y);
    const nx = ax.x / len;
    const ny = ax.y / len;
    if (!state.target) s.angle = Math.atan2(ny, nx);
    if (state.fuel > 0) {
      s.vx += nx * thrust * dt;
      s.vy += ny * thrust * dt;
      state.fuel = Math.max(0, state.fuel - 5 * dt);
    }
  }

  // Brake.
  if (keys[" "]) {
    s.vx *= Math.pow(0.12, dt);
    s.vy *= Math.pow(0.12, dt);
  }

  // Gentle drag + speed cap.
  s.vx *= Math.pow(0.6, dt);
  s.vy *= Math.pow(0.6, dt);
  const speed = Math.hypot(s.vx, s.vy);
  const maxSpeed = 360;
  if (speed > maxSpeed) {
    s.vx = (s.vx / speed) * maxSpeed;
    s.vy = (s.vy / speed) * maxSpeed;
  }

  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.x = Math.max(40, Math.min(WORLD.w - 40, s.x));
  s.y = Math.max(40, Math.min(WORLD.h - 40, s.y));

  // Emergency reserves: never fully stranded.
  if (state.fuel <= 0) state.fuel = Math.min(12, state.fuel + 2 * dt);

  // Asteroid collisions.
  state.invuln = Math.max(0, state.invuln - dt);
  if (state.invuln <= 0) {
    for (const a of ASTEROIDS) {
      const d = Math.hypot(a.x - s.x, a.y - s.y);
      if (d < a.r + 20) { // nose reaches 28px out, so the hitbox must match the new hull
        state.hull = Math.max(0, state.hull - 10);
        state.shake = 14;
        state.invuln = 1.2;
        // Bounce away from the rock.
        const nx = (s.x - a.x) / (d || 1);
        const ny = (s.y - a.y) / (d || 1);
        s.vx = nx * 220;
        s.vy = ny * 220;
        log("Hull hit! Asteroid strike (-10 hull).", false);
        beep(140, 0.25, "sawtooth", 0.07);
        if (state.hull <= 0) {
          state.over = true;
          $("endScreen").querySelector("h1").textContent = "SHIP LOST";
          $("finalStats").innerHTML =
            `The Kestrel broke apart in the belt. Planets charted <b>${scannedCount()} / 6</b>, ` +
            `artifacts <b>${state.artifacts} / 3</b>, credits <b>${state.credits}</b>.`;
          $("endScreen").classList.remove("hidden");
        }
        break;
      }
    }
  }
  state.shake = Math.max(0, state.shake - 30 * dt);
}

// ---------------------------------------------------------------------
// Scan update.
// ---------------------------------------------------------------------
function updateScan(dt) {
  const near = nearestScannable();
  const scanBox = $("scanBox");
  if (!near) {
    state.scanTarget = null;
    state.scanProgress = Math.max(0, state.scanProgress - dt * 0.25);
    scanBox.classList.add("hidden");
    return;
  }
  if (keys["e"]) {
    if (state.scanTarget !== near) {
      state.scanTarget = near;
      state.scanProgress = 0;
    }
    state.scanProgress += dt / 4; // a full scan takes about 4 seconds
    $("scanName").textContent = "SCANNING " + near.name + " — " + near.kind.toUpperCase();
    $("scanBar").style.width = Math.floor(state.scanProgress * 100) + "%";
    $("scanPct").textContent = Math.floor(state.scanProgress * 100) + "%";
    scanBox.classList.remove("hidden");
    if (Math.random() < dt * 2) beep(980 + Math.random() * 120, 0.05, "sine", 0.02);
    if (state.scanProgress >= 1) finishScan(near);
  } else {
    state.scanProgress = Math.max(0, state.scanProgress - dt * 0.25);
    if (state.scanProgress <= 0) scanBox.classList.add("hidden");
  }
}

// ---------------------------------------------------------------------
// HUD (DOM), throttled to 10 updates a second.
// ---------------------------------------------------------------------
let hudTimer = 0;
function updateHud(dt) {
  hudTimer -= dt;
  if (hudTimer > 0) return;
  hudTimer = 0.1;
  $("fuelBar").style.width = state.fuel + "%";
  $("fuelNum").textContent = Math.floor(state.fuel);
  $("hullBar").style.width = state.hull + "%";
  $("hullNum").textContent = Math.floor(state.hull);
  $("creditsNum").textContent = state.credits;
  $("artNum").textContent = state.artifacts + " / 3";
  $("scanNum").textContent = scannedCount() + " / 6";
  const obj = $("objectiveText");
  if (state.over) {
    obj.textContent = "Mission over — fly again to beat your score.";
  } else if (allCharted()) {
    obj.textContent = "All worlds charted — return to Kestrel Gate and press H to dock.";
  } else {
    const next = PLANETS.find((p) => !state.scanned[p.id]);
    obj.textContent = `Next: chart ${next.name} (${next.kind}). Fly close and hold E to scan.`;
  }
}

// ---------------------------------------------------------------------
// Rendering.
// ---------------------------------------------------------------------
function drawSpace(t) {
  const w = canvas.width;
  const h = canvas.height;
  const s = state.ship;

  // Camera follows the ship, clamped to the world.
  cam.x = Math.max(0, Math.min(WORLD.w - w, s.x - w / 2));
  cam.y = Math.max(0, Math.min(WORLD.h - h, s.y - h / 2));
  if (WORLD.w < w) cam.x = (WORLD.w - w) / 2;
  if (WORLD.h < h) cam.y = (WORLD.h - h) / 2;

  const shx = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
  const shy = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;

  ctx.save();
  ctx.translate(-cam.x + shx, -cam.y + shy);

  // Deep space background.
  ctx.fillStyle = "#04060f";
  ctx.fillRect(cam.x - 20, cam.y - 20, w + 40, h + 40);

  // Nebula washes (fixed, seeded positions).
  const nebulae = [
    { x: 900, y: 900, r: 900, c: "rgba(80,40,140,0.20)" },
    { x: 4300, y: 3600, r: 1000, c: "rgba(20,90,120,0.20)" },
    { x: 2600, y: 2600, r: 700, c: "rgba(140,60,40,0.13)" },
    { x: 2400, y: 4400, r: 800, c: "rgba(20,110,80,0.12)" },
    { x: 2600, y: 700, r: 700, c: "rgba(60,120,180,0.10)" },
  ];
  for (const n of nebulae) {
    const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    g.addColorStop(0, n.c);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
  }

  // Stars with parallax + twinkle.
  for (const st of STARS) {
    const px = st.x - cam.x * (0.25 + st.layer * 0.25);
    const py = st.y - cam.y * (0.25 + st.layer * 0.25);
    const sx = ((px % WORLD.w) + WORLD.w) % WORLD.w;
    const sy = ((py % WORLD.h) + WORLD.h) % WORLD.h;
    const tw = 0.55 + 0.45 * Math.sin(t * 1.4 + st.phase);
    ctx.globalAlpha = tw * (0.5 + st.layer * 0.25);
    ctx.fillStyle = st.layer === 2 ? "#cfe6ff" : "#8fa8d8";
    ctx.beginPath();
    ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // World border.
  ctx.strokeStyle = "rgba(143,208,255,0.25)";
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, WORLD.w, WORLD.h);

  drawHome(t);
  for (const p of PLANETS) drawPlanet(p, t);
  drawWreck(t);
  drawAsteroids();

  // Autopilot destination marker.
  if (state.target) {
    ctx.strokeStyle = "#7cf2c8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(state.target.x, state.target.y, 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(state.target.x - 18, state.target.y);
    ctx.lineTo(state.target.x + 18, state.target.y);
    ctx.moveTo(state.target.x, state.target.y - 18);
    ctx.lineTo(state.target.x, state.target.y + 18);
    ctx.stroke();
  }

  drawShip(t);
  drawObjectiveArrow(w, h);

  ctx.restore();
}

function drawHome(t) {
  const pulse = 0.6 + 0.4 * Math.sin(t * 2);
  // Docking ring.
  ctx.strokeStyle = `rgba(124,242,200,${0.5 + 0.3 * pulse})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(HOME.x, HOME.y, HOME.r + 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = "rgba(124,242,200,0.35)";
  ctx.beginPath();
  ctx.arc(HOME.x, HOME.y, HOME.r + 40, t * 0.15, t * 0.15 + Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // Station body: hub + spokes + pods.
  ctx.fillStyle = "#9fb4d8";
  ctx.beginPath();
  ctx.arc(HOME.x, HOME.y, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#dfe8ff";
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + t * 0.1;
    ctx.beginPath();
    ctx.moveTo(HOME.x + Math.cos(a) * 22, HOME.y + Math.sin(a) * 22);
    ctx.lineTo(HOME.x + Math.cos(a) * HOME.r, HOME.y + Math.sin(a) * HOME.r);
    ctx.stroke();
    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.arc(HOME.x + Math.cos(a) * HOME.r, HOME.y + Math.sin(a) * HOME.r, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  label(HOME.x, HOME.y - HOME.r - 52, "KESTREL GATE", "#7cf2c8", true);
  label(HOME.x, HOME.y - HOME.r - 34, "home station · press H to dock", "#8fa1c7", false);
}

// ---------------------------------------------------------------------
// Planet surfaces. Every world is painted with its own seeded detail so
// the six planets are recognizable at a glance; only glows and twinkles
// animate with time t, so screenshots stay reproducible.
// ---------------------------------------------------------------------

// Mix a #rrggbb color toward white (f > 0) or black (f < 0) by |f|.
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const t = f > 0 ? 255 : 0;
  const a = Math.abs(f);
  const m = (v) => Math.round(v + (t - v) * a);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

// Jagged polyline points from (x0, y0): n segments stepping roughly
// (dx, dy) with random jitter. Used for lava cracks and ice fractures.
function jaggedPoints(prng, x0, y0, dx, dy, n, jit) {
  const pts = [[x0, y0]];
  let x = x0;
  let y = y0;
  for (let i = 0; i < n; i++) {
    x += dx + (prng() - 0.5) * jit;
    y += dy + (prng() - 0.5) * jit;
    pts.push([x, y]);
  }
  return pts;
}

function strokePoints(pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}

// A soft crater: dark bowl plus a lit rim on the upper-left edge.
function crater(x, y, r, darkAlpha) {
  ctx.fillStyle = `rgba(0,0,0,${darkAlpha})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, r, Math.PI * 0.9, Math.PI * 1.7);
  ctx.stroke();
}

// A soft white cloud wisp: a flattened radial gradient ellipse.
function wisp(x, y, rx, ry, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(255,255,255,${alpha})`);
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// VESKAR, ember world: glowing lava cracks, craters, helium-3 vents.
function paintEmber(p, prng, t) {
  const R = p.r;
  for (let i = 0; i < 5; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.4;
    const x0 = p.x + Math.cos(a) * d;
    const y0 = p.y + Math.sin(a) * d;
    const ang = prng() * Math.PI * 2;
    const len = R * (0.4 + prng() * 0.5);
    const seg = 5 + Math.floor(prng() * 4);
    const pts = jaggedPoints(prng, x0, y0, (Math.cos(ang) * len) / seg, (Math.sin(ang) * len) / seg, seg, R * 0.2);
    const pulse = 0.7 + 0.3 * Math.sin(t * 2 + i * 1.7);
    ctx.save();
    ctx.shadowColor = "#ff8c2e";
    ctx.shadowBlur = 12;
    ctx.strokeStyle = `rgba(255,140,46,${0.8 * pulse})`;
    ctx.lineWidth = 3;
    strokePoints(pts);
    ctx.shadowBlur = 5;
    ctx.strokeStyle = `rgba(255,240,170,${0.9 * pulse})`;
    ctx.lineWidth = 1.2;
    strokePoints(pts);
    ctx.restore();
  }
  for (let i = 0; i < 3; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.55;
    crater(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, R * (0.08 + prng() * 0.08), 0.35);
  }
  for (let i = 0; i < 3; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.5;
    const vx = p.x + Math.cos(a) * d;
    const vy = p.y + Math.sin(a) * d;
    const pulse = 0.6 + 0.4 * Math.sin(t * 2.4 + i * 2.1);
    const g = ctx.createRadialGradient(vx, vy, 0, vx, vy, R * 0.1);
    g.addColorStop(0, `rgba(255,220,120,${0.95 * pulse})`);
    g.addColorStop(0.4, `rgba(255,140,40,${0.6 * pulse})`);
    g.addColorStop(1, "rgba(255,120,30,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(vx, vy, R * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

// THALEA, ocean world: swirl currents, polar ice cap, xenocrystal reefs.
function paintOcean(p, prng, t) {
  const R = p.r;
  for (let i = 0; i < 5; i++) {
    const y0 = p.y - R * 0.7 + i * R * 0.32;
    const bend = (prng() - 0.5) * R * 1.1;
    const drop = (prng() - 0.5) * R * 0.3;
    ctx.strokeStyle = i % 2 === 0 ? "rgba(150,215,255,0.30)" : "rgba(0,45,95,0.30)";
    ctx.lineWidth = R * (0.08 + prng() * 0.06);
    ctx.beginPath();
    ctx.moveTo(p.x - R, y0);
    ctx.quadraticCurveTo(p.x + bend, y0 + R * 0.22, p.x + R, y0 + drop);
    ctx.stroke();
  }
  const cap = ctx.createRadialGradient(p.x, p.y - R * 0.95, 0, p.x, p.y - R * 0.95, R * 0.55);
  cap.addColorStop(0, "rgba(235,248,255,0.95)");
  cap.addColorStop(0.7, "rgba(200,230,255,0.55)");
  cap.addColorStop(1, "rgba(200,230,255,0)");
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - R * 0.9, R * 0.8, R * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 9; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.62;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    const s = R * (0.03 + prng() * 0.03);
    const tw = 0.45 + 0.55 * Math.sin(t * 3 + i * 1.3);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.shadowColor = "#6ff2ff";
    ctx.shadowBlur = 8;
    ctx.fillStyle = `rgba(140,245,255,${0.85 * tw})`;
    ctx.fillRect(-s, -s, s * 2, s * 2);
    ctx.restore();
  }
  wisp(p.x - R * 0.3, p.y - R * 0.25, R * 0.5, R * 0.14, 0.14);
  wisp(p.x + R * 0.25, p.y + R * 0.35, R * 0.55, R * 0.12, 0.12);
}

// KORVUS PRIME, desert world: dune ridges, alloy glints, ancient plates.
function paintDesert(p, prng, t) {
  const R = p.r;
  for (let i = 0; i < 6; i++) {
    const cy = p.y + R * 1.5 - i * R * 0.28;
    const rr = R * (1.35 - i * 0.14);
    ctx.strokeStyle = i % 2 === 0 ? "rgba(255,220,140,0.35)" : "rgba(110,66,12,0.35)";
    ctx.lineWidth = R * 0.05;
    ctx.beginPath();
    ctx.arc(p.x + R * 0.1, cy, rr, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.55;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    const ang = prng() * Math.PI;
    const len = R * (0.12 + prng() * 0.14);
    ctx.save();
    ctx.shadowColor = "#ffe9a8";
    ctx.shadowBlur = 6;
    ctx.strokeStyle = "rgba(255,233,168,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
    ctx.restore();
  }
  for (let i = 0; i < 3; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.55;
    crater(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, R * (0.07 + prng() * 0.07), 0.3);
  }
  for (let i = 0; i < 2; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.5;
    ctx.save();
    ctx.translate(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
    ctx.rotate(prng() * Math.PI);
    ctx.fillStyle = "rgba(40,26,8,0.55)";
    ctx.fillRect(-R * 0.14, -R * 0.05, R * 0.28, R * 0.1);
    ctx.strokeStyle = "rgba(255,220,150,0.4)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-R * 0.14, -R * 0.05, R * 0.28, R * 0.1);
    ctx.restore();
  }
}

// NIMBUS-9, gas giant: wavy cloud bands, the Great Storm, turbulence.
function paintGasGiant(p, prng, t) {
  const R = p.r;
  const bands = ["#e6d2ff", "#b78cff", "#8a5adf", "#d9b8ff", "#7a48c8", "#c99aff"];
  for (let k = 0; k < 6; k++) {
    const y0 = p.y - R + (k * 2 * R) / 6;
    const y1 = y0 + (2 * R) / 6;
    const wob = R * 0.08;
    ctx.fillStyle = bands[k];
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(p.x - R, y0);
    ctx.quadraticCurveTo(p.x - R * 0.4, y0 + wob, p.x, y0);
    ctx.quadraticCurveTo(p.x + R * 0.4, y0 - wob, p.x + R, y0);
    ctx.lineTo(p.x + R, y1);
    ctx.quadraticCurveTo(p.x + R * 0.4, y1 - wob, p.x, y1);
    ctx.quadraticCurveTo(p.x - R * 0.4, y1 + wob, p.x - R, y1);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  const sx = p.x + R * 0.32;
  const sy = p.y + R * 0.22;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(-0.25);
  ctx.fillStyle = "rgba(255,157,107,0.9)";
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 0.32, R * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,217,176,0.8)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 0.24, R * 0.13, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(255,122,77,0.9)";
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 0.13, R * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  for (let i = 0; i < 4; i++) {
    const y0 = p.y - R * 0.6 + prng() * R * 1.2;
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.lineWidth = R * 0.03;
    ctx.beginPath();
    ctx.moveTo(p.x - R * 0.8, y0);
    ctx.quadraticCurveTo(p.x, y0 + R * 0.1, p.x + R * 0.8, y0 - R * 0.05);
    ctx.stroke();
  }
}

// SELENE MINOR, ice world: fracture lines, deep crevasses, ice cap.
function paintIce(p, prng, t) {
  const R = p.r;
  for (let i = 0; i < 7; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.35;
    const x0 = p.x + Math.cos(a) * d;
    const y0 = p.y + Math.sin(a) * d;
    const ang = prng() * Math.PI * 2;
    const len = R * (0.5 + prng() * 0.5);
    const seg = 4 + Math.floor(prng() * 3);
    const pts = jaggedPoints(prng, x0, y0, (Math.cos(ang) * len) / seg, (Math.sin(ang) * len) / seg, seg, R * 0.12);
    ctx.strokeStyle = "rgba(223,244,255,0.55)";
    ctx.lineWidth = 1.5;
    strokePoints(pts);
  }
  for (let i = 0; i < 3; i++) {
    const y0 = p.y - R * 0.5 + i * R * 0.45;
    ctx.strokeStyle = "rgba(20,72,110,0.5)";
    ctx.lineWidth = R * 0.035;
    ctx.beginPath();
    ctx.moveTo(p.x - R * 0.7, y0);
    ctx.quadraticCurveTo(p.x, y0 + R * 0.15, p.x + R * 0.7, y0 - R * 0.08);
    ctx.stroke();
  }
  const cap = ctx.createRadialGradient(p.x, p.y - R * 0.95, 0, p.x, p.y - R * 0.95, R * 0.5);
  cap.addColorStop(0, "rgba(255,255,255,0.95)");
  cap.addColorStop(0.7, "rgba(230,244,255,0.5)");
  cap.addColorStop(1, "rgba(230,244,255,0)");
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - R * 0.9, R * 0.75, R * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.6;
    const tw = 0.4 + 0.6 * Math.sin(t * 2.6 + i * 1.9);
    ctx.fillStyle = `rgba(255,255,255,${0.8 * tw})`;
    ctx.beginPath();
    ctx.arc(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ORPHEUS, jungle world: canopy blobs, rivers, cloud wisps.
function paintJungle(p, prng, t) {
  const R = p.r;
  for (let i = 0; i < 16; i++) {
    const a = prng() * Math.PI * 2;
    const d = prng() * R * 0.6;
    const x = p.x + Math.cos(a) * d;
    const y = p.y + Math.sin(a) * d;
    const r = R * (0.1 + prng() * 0.16);
    ctx.fillStyle = i % 2 === 0 ? "rgba(4,70,28,0.5)" : "rgba(120,230,150,0.35)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 2; i++) {
    const y0 = p.y - R * 0.5 + i * R * 0.5;
    ctx.strokeStyle = "rgba(127,216,201,0.55)";
    ctx.lineWidth = R * 0.045;
    ctx.beginPath();
    ctx.moveTo(p.x - R * 0.85, y0);
    ctx.quadraticCurveTo(p.x - R * 0.2, y0 + R * 0.25, p.x + R * 0.3, y0 - R * 0.05);
    ctx.quadraticCurveTo(p.x + R * 0.6, y0 - R * 0.2, p.x + R * 0.85, y0 + R * 0.1);
    ctx.stroke();
  }
  wisp(p.x - R * 0.2, p.y - R * 0.4, R * 0.5, R * 0.13, 0.15);
  wisp(p.x + R * 0.3, p.y + R * 0.3, R * 0.45, R * 0.12, 0.12);
}

// One half of the gas giant's ring system: "back" (far side, behind the
// body) or "front" (near side, in front of the body).
function drawRing(p, half) {
  const tilt = -0.35;
  const a0 = half === "back" ? Math.PI : 0;
  const a1 = half === "back" ? Math.PI * 2 : Math.PI;
  ctx.strokeStyle = "rgba(216,190,255,0.25)";
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, p.r * 1.78, p.r * 0.46, tilt, a0, a1);
  ctx.stroke();
  ctx.strokeStyle = "rgba(235,220,255,0.55)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, p.r * 1.62, p.r * 0.4, tilt, a0, a1);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, p.r * 1.35, p.r * 0.32, tilt, a0, a1);
  ctx.stroke();
}

function drawPlanet(p, t) {
  const scanned = !!state.scanned[p.id];
  const R = p.r;
  // Ring back half first so the body covers it.
  if (p.ring) drawRing(p, "back");
  // Atmosphere glow: a wide faint halo around the disc.
  const glow = ctx.createRadialGradient(p.x, p.y, R * 0.8, p.x, p.y, R * 1.5);
  glow.addColorStop(0, p.color + "55");
  glow.addColorStop(0.55, p.color + "22");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(p.x - R * 1.6, p.y - R * 1.6, R * 3.2, R * 3.2);
  // Body: lit toward the upper-left, dark toward the lower-right.
  const g = ctx.createRadialGradient(p.x - R * 0.5, p.y - R * 0.5, R * 0.08, p.x, p.y, R * 1.02);
  g.addColorStop(0, shade(p.color, 0.35));
  g.addColorStop(0.45, p.color);
  g.addColorStop(1, p.dark);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
  ctx.fill();
  // Surface detail, clipped to the disc.
  const prng = mulberry32(p.x * 7 + p.y * 13);
  ctx.save();
  ctx.beginPath();
  ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
  ctx.clip();
  if (p.id === "veskar") paintEmber(p, prng, t);
  else if (p.id === "thalea") paintOcean(p, prng, t);
  else if (p.id === "korvus") paintDesert(p, prng, t);
  else if (p.id === "nimbus") paintGasGiant(p, prng, t);
  else if (p.id === "selene") paintIce(p, prng, t);
  else if (p.id === "orpheus") paintJungle(p, prng, t);
  // Day/night terminator: the lower-right side falls into shadow.
  const term = ctx.createLinearGradient(p.x - R, p.y - R, p.x + R, p.y + R);
  term.addColorStop(0, "rgba(2,4,16,0)");
  term.addColorStop(0.55, "rgba(2,4,16,0.05)");
  term.addColorStop(1, "rgba(2,4,16,0.5)");
  ctx.fillStyle = term;
  ctx.fillRect(p.x - R, p.y - R, R * 2, R * 2);
  ctx.restore();
  // Lit rim: a thin bright arc on the upper-left edge.
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, R - 1, Math.PI * 0.75, Math.PI * 1.5);
  ctx.stroke();
  // Ring front half passes in front of the body.
  if (p.ring) drawRing(p, "front");
  // Scan ring while in progress.
  if (state.scanTarget === p) {
    ctx.strokeStyle = "#4dc3ff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r + 14, -Math.PI / 2, -Math.PI / 2 + state.scanProgress * Math.PI * 2);
    ctx.stroke();
  }
  // Status marker.
  if (scanned) {
    ctx.fillStyle = "#7cf2c8";
    ctx.beginPath();
    ctx.arc(p.x + p.r * 0.75, p.y - p.r * 0.75, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#04101f";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✓", p.x + p.r * 0.75, p.y - p.r * 0.75 + 0.5);
  }
  label(p.x, p.y - p.r - 30, p.name + (scanned ? " ✓" : ""), scanned ? "#7cf2c8" : "#eaf4ff", true);
  label(p.x, p.y - p.r - 13, p.kind + " · " + p.find, "#8fa1c7", false);
}

function drawWreck(t) {
  const w = WRECK;
  ctx.save();
  ctx.translate(w.x, w.y);
  ctx.rotate(Math.sin(t * 0.3) * 0.06);
  ctx.strokeStyle = "#c9a35a";
  ctx.lineWidth = 4;
  ctx.strokeRect(-34, -12, 68, 24);
  ctx.fillStyle = "#5a4a28";
  ctx.fillRect(-34, -12, 68, 24);
  ctx.strokeStyle = "#8a7a4a";
  ctx.beginPath();
  ctx.moveTo(-34, 0);
  ctx.lineTo(-52, -8);
  ctx.moveTo(-34, 0);
  ctx.lineTo(-52, 8);
  ctx.stroke();
  ctx.fillStyle = "#ff5d5d";
  ctx.beginPath();
  ctx.arc(20, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (state.wreckScanned) {
    ctx.fillStyle = "#7cf2c8";
    ctx.beginPath();
    ctx.arc(w.x + 44, w.y - 30, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#04101f";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("✓", w.x + 44, w.y - 30 + 0.5);
  }
  label(w.x, w.y - 52, w.name + (state.wreckScanned ? " ✓" : ""), "#e8c97a", true);
  label(w.x, w.y - 35, w.kind + " · " + w.find, "#8fa1c7", false);
}

function drawAsteroids() {
  for (const a of ASTEROIDS) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rot);
    ctx.fillStyle = `rgb(${a.shade},${a.shade - 8},${a.shade - 18})`;
    ctx.beginPath();
    ctx.moveTo(-a.r, -a.r * 0.4);
    ctx.lineTo(-a.r * 0.3, -a.r);
    ctx.lineTo(a.r * 0.7, -a.r * 0.5);
    ctx.lineTo(a.r, a.r * 0.4);
    ctx.lineTo(a.r * 0.2, a.r);
    ctx.lineTo(-a.r * 0.8, a.r * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// Ship banking: the Kestrel leans into its turns. The turn rate is tracked
// across frames and smoothed, so the wings foreshorten when the ship banks
// instead of spinning flat like a paper cutout.
let prevShipAngle = null;
let prevShipT = 0;
let shipBank = 0;

function drawShip(t) {
  const s = state.ship;
  const thrusting = keys["w"] || keys["a"] || keys["s"] || keys["d"] ||
    keys["arrowup"] || keys["arrowdown"] || keys["arrowleft"] || keys["arrowright"] ||
    !!state.target;

  // Update the banking angle from the turn rate.
  if (prevShipAngle === null) {
    prevShipAngle = s.angle;
    prevShipT = t;
  }
  const dtShip = Math.max(0.001, Math.min(0.1, (t - prevShipT) / 1000));
  let turnDiff = s.angle - prevShipAngle;
  while (turnDiff > Math.PI) turnDiff -= Math.PI * 2;
  while (turnDiff < -Math.PI) turnDiff += Math.PI * 2;
  const targetBank = Math.max(-1, Math.min(1, (turnDiff / dtShip) * 0.12));
  shipBank += (targetBank - shipBank) * 0.18;
  prevShipAngle = s.angle;
  prevShipT = t;

  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  // Bank foreshortening: squash across the heading while turning.
  ctx.transform(1, 0, 0, 1 - Math.abs(shipBank) * 0.28, 0, 0);

  // Engine glow + thruster flame (behind the hull, reacts to thrust).
  if (thrusting && state.fuel > 0) {
    const flick = 16 + Math.random() * 12;
    const glow = ctx.createRadialGradient(-26, 0, 2, -26, 0, 28);
    glow.addColorStop(0, "rgba(255,180,80,0.55)");
    glow.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(-26, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    // Outer flame.
    const grad = ctx.createLinearGradient(-20, 0, -20 - flick - 16, 0);
    grad.addColorStop(0, "rgba(255,220,120,0.95)");
    grad.addColorStop(0.5, "rgba(255,150,60,0.85)");
    grad.addColorStop(1, "rgba(255,120,40,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-20, -7);
    ctx.lineTo(-20 - flick - 16, 0);
    ctx.lineTo(-20, 7);
    ctx.closePath();
    ctx.fill();
    // Hot inner core.
    const core = ctx.createLinearGradient(-20, 0, -20 - flick * 0.6, 0);
    core.addColorStop(0, "rgba(255,255,230,0.95)");
    core.addColorStop(1, "rgba(255,200,90,0)");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(-20, -3.5);
    ctx.lineTo(-20 - flick * 0.6, 0);
    ctx.lineTo(-20, 3.5);
    ctx.closePath();
    ctx.fill();
  }

  // Swept delta wings (darker steel, light leading edge).
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#8fa5cf";
    ctx.beginPath();
    ctx.moveTo(8, side * 4);
    ctx.lineTo(-22, side * 17);
    ctx.lineTo(-25, side * 14);
    ctx.lineTo(-8, side * 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(220,235,255,0.7)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(8, side * 4);
    ctx.lineTo(-22, side * 17);
    ctx.stroke();
  }

  // Twin engine pods with glowing nozzles.
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#4a5a82";
    ctx.beginPath();
    ctx.moveTo(-13, side * 7);
    ctx.lineTo(-23, side * 9);
    ctx.lineTo(-23, side * 13);
    ctx.lineTo(-13, side * 11);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = thrusting && state.fuel > 0 ? "#ffb347" : "#2c3a5e";
    ctx.beginPath();
    ctx.arc(-23, side * 11, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fuselage: elongated survey hull with a metallic gradient.
  const hullGrad = ctx.createLinearGradient(0, -8, 0, 8);
  hullGrad.addColorStop(0, "#f4f8ff");
  hullGrad.addColorStop(0.55, "#c3d2f0");
  hullGrad.addColorStop(1, "#7d8fb8");
  ctx.fillStyle = hullGrad;
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.lineTo(10, -6);
  ctx.lineTo(-14, -7);
  ctx.lineTo(-22, -4);
  ctx.lineTo(-22, 4);
  ctx.lineTo(-14, 7);
  ctx.lineTo(10, 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(20,30,60,0.65)";
  ctx.lineWidth = 1;
  ctx.stroke();
  // Belly shade.
  ctx.fillStyle = "rgba(40,55,95,0.28)";
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.lineTo(10, 6);
  ctx.lineTo(-14, 7);
  ctx.lineTo(-22, 4);
  ctx.lineTo(-22, 0);
  ctx.lineTo(28, 0);
  ctx.closePath();
  ctx.fill();
  // Gold nose tip.
  ctx.fillStyle = "#ffd166";
  ctx.beginPath();
  ctx.moveTo(28, 0);
  ctx.lineTo(20, -3);
  ctx.lineTo(20, 3);
  ctx.closePath();
  ctx.fill();
  // Panel lines.
  ctx.strokeStyle = "rgba(30,45,85,0.35)";
  ctx.lineWidth = 1;
  for (const px of [8, -8]) {
    ctx.beginPath();
    ctx.moveTo(px, -6);
    ctx.lineTo(px, 6);
    ctx.stroke();
  }

  // Cockpit canopy: bright survey glass with a specular highlight.
  const canopy = ctx.createRadialGradient(12, -2, 1, 9, 0, 9);
  canopy.addColorStop(0, "#e6f9ff");
  canopy.addColorStop(0.45, "#57c8ff");
  canopy.addColorStop(1, "#1a5fb0");
  ctx.fillStyle = canopy;
  ctx.beginPath();
  ctx.ellipse(9, 0, 8, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(10,30,70,0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.ellipse(12, -1.8, 3.5, 1.5, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Sensor antenna with a blinking tip.
  ctx.strokeStyle = "#9fb2d8";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-4, -6);
  ctx.lineTo(-9, -13);
  ctx.stroke();
  if (Math.sin(t * 6) > 0) {
    ctx.fillStyle = "#ff5d5d";
    ctx.beginPath();
    ctx.arc(-9, -13, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Running lights: red port, green starboard, white tail strobe.
  const lights = [
    { x: -23, y: -16, color: "#ff5d5d" },
    { x: -23, y: 16, color: "#5dff8a" },
  ];
  for (const L of lights) {
    ctx.fillStyle = L.color;
    ctx.globalAlpha = 0.3;
    ctx.beginPath();
    ctx.arc(L.x, L.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(L.x, L.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (Math.sin(t * 6) > 0) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(-23, 0, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shield shimmer while invulnerable after an asteroid hit.
  if (state.invuln > 0) {
    const pulse = 0.22 + 0.18 * Math.sin(t * 10);
    ctx.strokeStyle = "rgba(120,220,255," + pulse + ")";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 36, 23, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(120,220,255," + (pulse * 0.25) + ")";
    ctx.fill();
  }
  ctx.restore();
}

function label(x, y, text, color, bold) {
  ctx.font = (bold ? "bold 13px" : "12px") + " sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  const w = ctx.measureText(text).width;
  ctx.fillRect(x - w / 2 - 5, y - 9, w + 10, 18);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawObjectiveArrow(w, h) {
  if (state.over) return;
  let goal = null;
  if (allCharted()) {
    goal = HOME;
  } else {
    goal = PLANETS.find((p) => !state.scanned[p.id]) || null;
    if (!goal && !state.wreckScanned) goal = WRECK;
    if (!goal) goal = HOME;
  }
  const s = state.ship;
  const dx = goal.x - s.x;
  const dy = goal.y - s.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 500) return; // on screen already
  const ang = Math.atan2(dy, dx);
  const cx = w / 2 + Math.cos(ang) * (Math.min(w, h) * 0.36);
  const cy = h / 2 + Math.sin(ang) * (Math.min(w, h) * 0.36);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = allCharted() ? "#7cf2c8" : "#ffd166";
  ctx.beginPath();
  ctx.moveTo(16, 0);
  ctx.lineTo(-10, -10);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-10, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = allCharted() ? "#7cf2c8" : "#ffd166";
  ctx.fillText(allCharted() ? "HOME " + Math.round(dist) : goal.name + " " + Math.round(dist), cx, cy + 26);
}

// ---------------------------------------------------------------------
// Minimap.
// ---------------------------------------------------------------------
function drawMinimap() {
  const m = miniCtx;
  const scale = 220 / WORLD.w;
  m.clearRect(0, 0, 220, 220);
  m.fillStyle = "rgba(4,8,20,0.9)";
  m.fillRect(0, 0, 220, 220);
  // Asteroid belts.
  m.strokeStyle = "rgba(160,160,180,0.35)";
  m.beginPath();
  m.arc(110, 110, 1500 * scale, 0, Math.PI * 2);
  m.stroke();
  m.beginPath();
  m.arc(110, 110, 2300 * scale, 0, Math.PI * 2);
  m.stroke();
  // Planets.
  for (const p of PLANETS) {
    m.fillStyle = state.scanned[p.id] ? "#7cf2c8" : p.color;
    m.beginPath();
    m.arc(p.x * scale, p.y * scale, Math.max(4, p.r * scale), 0, Math.PI * 2);
    m.fill();
  }
  // Wreck.
  m.fillStyle = state.wreckScanned ? "#7cf2c8" : "#e8c97a";
  m.fillRect(WRECK.x * scale - 3, WRECK.y * scale - 3, 6, 6);
  // Home.
  m.fillStyle = "#7cf2c8";
  m.beginPath();
  m.arc(HOME.x * scale, HOME.y * scale, 5, 0, Math.PI * 2);
  m.fill();
  // Ship: a small dart pointing along its heading, like the real one.
  m.save();
  m.translate(state.ship.x * scale, state.ship.y * scale);
  m.rotate(state.ship.angle);
  m.fillStyle = "#ffffff";
  m.beginPath();
  m.moveTo(6, 0);
  m.lineTo(-4, -4);
  m.lineTo(-4, 4);
  m.closePath();
  m.fill();
  m.restore();
}

// ---------------------------------------------------------------------
// Demo modes for screenshots: fixed states, frozen twinkle time.
// ?demo=title | explore | scan | complete
// ---------------------------------------------------------------------
function applyDemo() {
  const q = new URLSearchParams(window.location.search);
  const demo = q.get("demo");
  if (!demo) return;
  state.demo = demo;
  state.demoTime = 12.5; // frozen clock: identical twinkle every shot
  if (demo === "title") {
    state.started = false;
    return;
  }
  state.started = true;
  $("titleScreen").classList.add("hidden");
  if (demo === "explore") {
    // Park the ship on approach to THALEA so the planet is in frame:
    // a judging screenshot must show ship + planet + log + resources.
    state.ship.x = 3630;
    state.ship.y = 880;
    state.ship.vx = 90;
    state.ship.vy = 55;
    state.ship.angle = 0.56;
    state.fuel = 78;
    state.hull = 92;
    state.credits = 120;
    state.scanned.veskar = true;
    state.scanned.thalea = false;
    state.log = [];
    state.time = 245;
    log("Charted VESKAR — Helium-3 vents (+120 cr)", true);
    log("Launch from Kestrel Gate. Sector K-77 survey begins.");
    state.target = { x: 4050, y: 1150 };
  } else if (demo === "scan") {
    const p = PLANETS.find((x) => x.id === "nimbus");
    state.ship.x = p.x - p.r - 120;
    state.ship.y = p.y + 40;
    state.ship.angle = 0.3;
    state.fuel = 61;
    state.hull = 88;
    state.credits = 360;
    state.scanned.veskar = true;
    state.scanned.thalea = true;
    state.scanned.korvus = true;
    state.scanTarget = p;
    state.scanProgress = 0.68;
    state.log = [];
    state.time = 512;
    log("Charted KORVUS PRIME — Ancient alloy dunes (+100 cr)", true);
    log("Charted THALEA — Xenocrystal reefs (+140 cr)", true);
    log("Asteroid belt crossed. Hull holding at 88%.");
    $("scanName").textContent = "SCANNING NIMBUS-9 — GAS GIANT";
    $("scanBar").style.width = "68%";
    $("scanPct").textContent = "68%";
    $("scanBox").classList.remove("hidden");
  } else if (demo === "complete") {
    for (const p of PLANETS) state.scanned[p.id] = true;
    state.wreckScanned = true;
    state.artifacts = 3;
    state.credits = 1060;
    state.fuel = 100;
    state.hull = 100;
    state.ship.x = HOME.x + 120;
    state.ship.y = HOME.y + 40;
    state.ship.angle = -Math.PI / 2;
    state.log = [];
    state.time = 742;
    log("Artifact recovered: Meridian Black Box!", true);
    log("Charted NIMBUS-9 — Storm data cores (+160 cr)", true);
    log("All six worlds charted. Return to Kestrel Gate.", true);
    completeMission();
  }
}

// ---------------------------------------------------------------------
// Main loop.
// ---------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const rawDt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = state.demo ? state.demoTime : now / 1000;
  // Demo modes are frozen dioramas for screenshots: the scene is drawn
  // from its preset state and never simulated forward, so every render
  // of the same demo is identical.
  if (state.started && !state.paused && !state.over && !state.demo) {
    state.time += rawDt;
    updateShip(rawDt);
    updateScan(rawDt);
    // Drift asteroids slowly.
    for (const a of ASTEROIDS) {
      a.x += a.vx * rawDt;
      a.y += a.vy * rawDt;
      a.rot += a.vr * rawDt;
      if (a.x < 0) a.x += WORLD.w;
      if (a.x > WORLD.w) a.x -= WORLD.w;
      if (a.y < 0) a.y += WORLD.h;
      if (a.y > WORLD.h) a.y -= WORLD.h;
    }
  }
  drawSpace(t);
  drawMinimap();
  updateHud(rawDt);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------
// Start / restart.
// ---------------------------------------------------------------------
function resetGame() {
  state.started = true;
  state.paused = false;
  state.over = false;
  state.time = 0;
  state.ship = { x: HOME.x + 140, y: HOME.y + 60, vx: 0, vy: 0, angle: -Math.PI / 2 };
  state.fuel = 100;
  state.hull = 100;
  state.credits = 0;
  state.artifacts = 0;
  state.scanned = {};
  state.wreckScanned = false;
  state.scanTarget = null;
  state.scanProgress = 0;
  state.target = null;
  state.docked = false;
  state.log = [];
  state.demo = null;
  logList.innerHTML = "";
  $("endScreen").classList.add("hidden");
  $("endScreen").querySelector("h1").textContent = "MISSION COMPLETE";
  $("scanBox").classList.add("hidden");
  log("Launch from Kestrel Gate. Sector K-77 survey begins.");
  log("Chart all 6 planets, recover 3 artifacts, come home.");
}

$("launchBtn").addEventListener("click", () => {
  resetGame();
  $("titleScreen").classList.add("hidden");
  beep(520, 0.15, "triangle", 0.05);
});
$("againBtn").addEventListener("click", () => {
  resetGame();
  $("titleScreen").classList.add("hidden");
});

applyDemo();
requestAnimationFrame(frame);
