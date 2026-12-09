import { MatchSmoke } from './smoke.js';
import {
  generateProceduralMatch,
  createFreshMatchSession,
} from './matchGenerator.js';
import {
  MatchDropSimulation,
  MatchPhysicsBody,
  getBaseSceneWidth,
  getMatchMetrics,
  pickRandomLanding,
} from './matchDrop.js';
import { MatchboxController } from './matchbox.js';
import { MatchFlameFX } from './matchFlame.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('smoke-canvas');
const fxCanvas = document.getElementById('fx-canvas');
const matchboxRoot = document.getElementById('matchbox-stage');
const matchScene = document.getElementById('match-scene');
const matchColdCanvas = document.getElementById('match-cold-canvas');
const matchLitCanvas = document.getElementById('match-lit-canvas');
const matchSlate = document.getElementById('match-slate');
const matchShadow = document.getElementById('match-shadow');
const matchEmberReflect = document.getElementById('match-ember-reflect');
const emberBtn = document.getElementById('ember-source');
const matchTip = document.getElementById('match-tip');
const remnant = document.getElementById('remnant');
const reigniteBtn = document.getElementById('reignite-btn');

const smoke = new MatchSmoke(canvas, { startLit: false });
const flameFX = new MatchFlameFX(fxCanvas);

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

/**
 * Comprueba si el segmento (x0,y0)->(x1,y1) intersecta un rectángulo (con margen).
 * Evita que un raspado muy rápido salte por encima de la lija entre fotogramas.
 */
function segmentIntersectsRect(x0, y0, x1, y1, rect, padX = 12, padY = 18) {
  const minX = rect.left - padX;
  const maxX = rect.right + padX;
  const minY = rect.top - padY;
  const maxY = rect.bottom + padY;

  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;

  const clip = (p, q) => {
    if (Math.abs(p) < 1e-6) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, x0 - minX) &&
    clip(dx, maxX - x0) &&
    clip(-dy, y0 - minY) &&
    clip(dy, maxY - y0)
  ) {
    return {
      hit: true,
      cx: x0 + dx * ((t0 + t1) * 0.5),
      cy: y0 + dy * ((t0 + t1) * 0.5),
    };
  }
  return { hit: false, cx: x1, cy: y1 };
}

// =========================================================
// Carga única de texturas macro base para el generador procedural
// =========================================================
let sourceColdImg = null;
let sourceLitImg = null;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(() => resolve(img), () => resolve(img));
      } else {
        resolve(img);
      }
    };
    img.onerror = reject;
    img.src = src;
  });
}

// =========================================================
// Geometría dinámica de la cerilla actual, suelo y emisor
// =========================================================
let matchGeometry = null;
let landing = null;
let restRect = null;
let physicsBody = null;
let freshMatchSession = null;

function applyLandingLayout() {
  if (!landing || !matchGeometry) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const boxWidth = getBaseSceneWidth(vw) * landing.depthScale;
  const bottomPx = Math.max(10, landing.bottomFrac * vh);
  const { comU, comV, tipU, tipV } = getMatchMetrics(matchGeometry, landing.flipped);

  matchScene.classList.toggle('is-flipped', landing.flipped);
  matchScene.style.width = `${boxWidth.toFixed(1)}px`;
  matchScene.style.left = `${(landing.leftFrac * 100).toFixed(3)}%`;
  matchScene.style.bottom = `max(${bottomPx.toFixed(1)}px, calc(env(safe-area-inset-bottom) + 6px))`;
  matchScene.style.transformOrigin = `${(comU * 100).toFixed(3)}% ${(comV * 100).toFixed(3)}%`;

  matchTip.style.left = `${(tipU * 100).toFixed(3)}%`;
  matchTip.style.top = `${(tipV * 100).toFixed(3)}%`;
}

function measureRestRect() {
  const prevTransform = matchScene.style.transform;
  matchScene.style.transform = '';
  const rect = matchScene.getBoundingClientRect();
  matchScene.style.transform = prevTransform;
  restRect = rect;
  return rect;
}

function syncHitBoxFromBody() {
  if (!physicsBody) return;
  const box = physicsBody.getHitBox();
  const pad = 26;
  const w = Math.max(44, box.width + pad * 2);
  const h = Math.max(44, box.height + pad * 2);
  emberBtn.style.left = '0px';
  emberBtn.style.top = '0px';
  emberBtn.style.width = `${w.toFixed(1)}px`;
  emberBtn.style.height = `${h.toFixed(1)}px`;
  emberBtn.style.transform = `translate3d(${(box.cx - w * 0.5).toFixed(1)}px, ${(box.cy - h * 0.5).toFixed(1)}px, 0) rotate(${box.angle.toFixed(4)}rad)`;
}

function syncEmitterFromSample(sample, { snap = false } = {}) {
  if (!sample) return;
  const nx = sample.tipX / Math.max(1, window.innerWidth);
  // En WebGL, Y=0 es el borde inferior y Y=1 el superior
  const ny = 1.0 - sample.tipY / Math.max(1, window.innerHeight);
  smoke.setEmitterPosition(nx, ny, { snap });
}

function updateFloorEffects(sample, { flameBoost = 0 } = {}) {
  if (!restRect || !matchGeometry || !sample) return;

  const { midX, spanWidth, height, tipX, tipHeight, impactFlash } = sample;
  const floorV = matchGeometry.floorY / matchGeometry.height;
  const floorY = restRect.top + restRect.height * floorV;
  const proximity = Math.exp(-height / 155);
  const tipProximity = Math.exp(-tipHeight / (flameBoost > 0 ? 150 : 65));

  // Brillo sutil de pizarra iluminado por la cercanía de la cerilla al suelo
  const slateW = Math.max(130, spanWidth * (2.1 + flameBoost * 0.5));
  const slateH = Math.max(18, restRect.height * 0.42);
  matchSlate.style.width = `${slateW.toFixed(1)}px`;
  matchSlate.style.height = `${slateH.toFixed(1)}px`;
  matchSlate.style.transform = `translate3d(${(midX - slateW * 0.5).toFixed(1)}px, ${(floorY - slateH * 0.42).toFixed(1)}px, 0)`;
  matchSlate.style.opacity = Math.min(1, proximity * 0.92 + flameBoost * tipProximity * 0.25).toFixed(3);

  // Sombra de contacto física bajo la cerilla
  const spread = 1.0 + Math.min(0.65, height / 260);
  const shadowW = Math.max(36, spanWidth * 1.08 * spread);
  const shadowH = Math.max(7, 9 + Math.min(10, height * 0.045));
  matchShadow.style.width = `${shadowW.toFixed(1)}px`;
  matchShadow.style.height = `${shadowH.toFixed(1)}px`;
  matchShadow.style.transform = `translate3d(${(midX - shadowW * 0.5).toFixed(1)}px, ${(floorY - shadowH * 0.44).toFixed(1)}px, 0)`;
  matchShadow.style.opacity = (proximity * 0.95).toFixed(3);

  // Reflejo cálido anaranjado de la brasa o de la llama viva sobre la pizarra oscura
  const emberSpread = 1.0 + Math.min(0.8, tipHeight / 140) + flameBoost * 0.85;
  const emberW = Math.max(30, restRect.width * (0.42 + flameBoost * 0.48) * emberSpread);
  const emberH = Math.max(10, restRect.height * (0.26 + flameBoost * 0.28) * emberSpread);
  const fxX = flameBoost > 0 && sample.burnFrontX !== undefined ? sample.burnFrontX : tipX;
  matchEmberReflect.style.width = `${emberW.toFixed(1)}px`;
  matchEmberReflect.style.height = `${emberH.toFixed(1)}px`;
  matchEmberReflect.style.transform = `translate3d(${(fxX - emberW * 0.5).toFixed(1)}px, ${(floorY - emberH * 0.36).toFixed(1)}px, 0)`;
  matchEmberReflect.style.opacity = Math.min(
    1,
    tipProximity * (0.78 + impactFlash * 0.45 + flameBoost * 0.52)
  ).toFixed(3);
}

function applyMatchPose(sample, { controlEmberGlow = false, flameBoost = 0 } = {}) {
  matchScene.style.transform = `translateX(-50%) translate3d(${sample.dx.toFixed(2)}px, ${sample.dy.toFixed(2)}px, 0) rotate(${sample.angle.toFixed(4)}rad)`;

  if (controlEmberGlow) {
    // Al agitar la cerilla en el aire o rebotar contra el suelo, el oxígeno aviva ligeramente la brasa
    const airFanGlow = Math.min(0.24, ((sample.speed || 0) / 1100) * 0.24);
    const impactGlow = (sample.impactFlash || 0) * 0.26;
    const emberOpacity = Math.min(1, 0.76 + Math.max(impactGlow, airFanGlow) + flameBoost * 0.24);
    matchLitCanvas.style.opacity = emberOpacity.toFixed(3);
  }

  updateFloorEffects(sample, { flameBoost });
}

// =========================================================
// Estado maestro de fases y ciclo de combustión
// =========================================================
const POST_LAND_DELAY = 0.22;

// 'preparing' | 'dropping' | 'settling' | 'smoking' | 'dragging' | 'freefall' | 'extinguished'
// | 'box-closed' | 'box-open' | 'unlit-dragging' | 'unlit-freefall' | 'unlit-rest'
// | 'burning-dragging' | 'burning-freefall' | 'burning-floor'
let phase = 'preparing';
let dropSim = null;
let dropElapsed = 0;
let settleElapsed = 0;

const burnState = {
  progress: 0,
  lastRenderedProgress: 0,
  maxBurn: 0.82,
  litElapsed: 0,
  holdLitElapsed: 0,
  heatWarning: 0,
  shakeEnergy: 0,
  prevTipVx: 0,
  prevTipVy: 0,
  recoilLockUntil: 0,
  prevHeadX: null,
  prevHeadY: null,
  strikeAccumDist: 0,
  strikePeakSpeed: 0,
  strikeSparkCooldown: 0,
  prevImpactFlash: 0,
  dismissTimer: null,
};

function resetBurnState() {
  clearTimeout(burnState.dismissTimer);
  burnState.dismissTimer = null;
  burnState.progress = 0;
  burnState.lastRenderedProgress = 0;
  burnState.maxBurn = 0.80 + Math.random() * 0.06;
  burnState.litElapsed = 0;
  burnState.holdLitElapsed = 0;
  burnState.heatWarning = 0;
  burnState.shakeEnergy = 0;
  burnState.prevTipVx = 0;
  burnState.prevTipVy = 0;
  burnState.recoilLockUntil = 0;
  burnState.prevHeadX = null;
  burnState.prevHeadY = null;
  burnState.strikeAccumDist = 0;
  burnState.strikePeakSpeed = 0;
  burnState.strikeSparkCooldown = 0;
  burnState.prevImpactFlash = 0;
}

function isUnlitPhase(p = phase) {
  return p === 'unlit-dragging' || p === 'unlit-freefall' || p === 'unlit-rest';
}

function isBurningPhase(p = phase) {
  return p === 'burning-dragging' || p === 'burning-freefall' || p === 'burning-floor';
}

// =========================================================
// Controlador de la caja de cerillas 3D (ritual de recarga)
// =========================================================
const matchbox = new MatchboxController(matchboxRoot, {
  onOpen() {
    phase = 'box-open';
  },
  onPickMatch(pickEvent) {
    spawnFreshMatchFromBox(pickEvent);
  },
});

function startMatchboxRitual() {
  resetGrabState();
  resetBurnState();
  flameFX.clear();
  freshMatchSession = null;
  physicsBody = null;
  dropSim = null;

  smoke.resetForDrop();

  emberBtn.classList.add('is-off');
  emberBtn.setAttribute('aria-disabled', 'true');
  matchLitCanvas.style.opacity = '';

  stage.classList.remove(
    'is-preparing',
    'is-dropping',
    'is-moving',
    'is-grabbing',
    'is-extinguished',
    'is-unlit',
    'is-burning'
  );
  stage.classList.add('is-matchbox-only');

  phase = 'box-closed';
  matchbox.showClosed();
}

function spawnFreshMatchFromBox({ clientX, clientY, pointerId }) {
  if (!sourceColdImg || !sourceLitImg) return;

  resetGrabState();
  resetBurnState();
  flameFX.clear();

  // 1. Crear una cerilla nueva intacta con capacidad de arder y consumirse en tiempo real
  freshMatchSession = createFreshMatchSession({
    coldImg: sourceColdImg,
    litImg: sourceLitImg,
    coldCanvas: matchColdCanvas,
    litCanvas: matchLitCanvas,
  });

  const initialRender = freshMatchSession.render(0, { isBurning: false });
  matchGeometry = initialRender.geometry;

  // 2. Preparar plano de suelo centrado con proporción coherente con la bandeja de la caja
  const isCompact = window.innerWidth <= 640;
  landing = {
    flipped: false,
    depth: 0.35,
    depthScale: isCompact ? 1.24 : 1.42,
    leftFrac: 0.5,
    bottomFrac: Math.min(0.11, 64 / Math.max(400, window.innerHeight)),
    restAngle: 0,
  };
  applyLandingLayout();
  measureRestRect();

  // 3. Crear cuerpo rígido y posicionar la cerilla directamente en la mano del usuario
  physicsBody = new MatchPhysicsBody({
    vw: window.innerWidth,
    vh: window.innerHeight,
    restRect,
    geometry: matchGeometry,
    flipped: landing.flipped,
    restAngle: 0,
  });

  stage.classList.remove(
    'is-preparing',
    'is-matchbox-only',
    'is-extinguished',
    'is-dropping',
    'is-burning'
  );
  stage.classList.add('is-unlit', 'is-moving');

  emberBtn.classList.remove('is-off');
  emberBtn.removeAttribute('aria-disabled');

  if (pointerId !== null) {
    // Sujeción inmediata desde la bandeja por el extremo de madera, cabeza lista para raspar
    physicsBody.beginGrab(clientX, clientY, {
      grabLocalFrac: 0.2,
      holdAngle: -0.18,
    });
    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: false });
    syncHitBoxFromBody();

    burnState.prevHeadX = sample.headX;
    burnState.prevHeadY = sample.headY;

    grabState.pointerId = pointerId;
    grabState.startX = clientX;
    grabState.startY = clientY;
    grabState.lastTime = performance.now();
    grabState.activeDrag = true;
    grabState.wasSmokingAtDown = false;

    try {
      emberBtn.setPointerCapture(pointerId);
    } catch {
      // Fallback: window recibe pointermove/pointerup sin captura explícita
    }

    phase = 'unlit-dragging';
    stage.classList.add('is-grabbing');
  } else {
    // Accesibilidad teclado: dejar la cerilla lista para agarrar bajo la caja girada
    physicsBody.syncFromPose({
      x: window.innerWidth * 0.5,
      y: window.innerHeight * 0.62,
      angle: -0.06,
      vx: 0,
      vy: 60,
      omega: 0.4,
      settled: false,
    });
    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: false });
    syncHitBoxFromBody();
    phase = 'unlit-freefall';
  }
}

function updateDynamicBurnVisuals(isBurning) {
  if (!freshMatchSession || !physicsBody) return;
  const res = freshMatchSession.render(burnState.progress, { isBurning });
  burnState.lastRenderedProgress = burnState.progress;
  matchGeometry = res.geometry;
  physicsBody.updateGeometry(matchGeometry);

  const { tipU, tipV } = getMatchMetrics(matchGeometry, landing.flipped);
  matchTip.style.left = `${(tipU * 100).toFixed(3)}%`;
  matchTip.style.top = `${(tipV * 100).toFixed(3)}%`;
}

function igniteMatch(sample, strikeDirX = 1) {
  phase = 'burning-dragging';
  stage.classList.remove('is-unlit');
  stage.classList.add('is-burning');

  burnState.progress = 0.025;
  burnState.litElapsed = 0;
  burnState.holdLitElapsed = 0;
  burnState.heatWarning = 0;
  burnState.shakeEnergy = 0;
  burnState.prevTipVx = sample.tipVx;
  burnState.prevTipVy = sample.tipVy;

  updateDynamicBurnVisuals(true);

  flameFX.triggerIgnition(sample.headX, sample.headY, strikeDirX);
  matchbox.pulseScrape(strikeDirX, 1.0);

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([12, 18, 28]);
  }

  // Breve voluta de humo sulfuroso en el chispazo inicial
  const nx = sample.headX / Math.max(1, window.innerWidth);
  const ny = 1.0 - sample.headY / Math.max(1, window.innerHeight);
  smoke.setEmitterPosition(nx, ny, { snap: true });
  smoke.splat(nx, ny + 0.004, strikeDirX * 14, 34, 0.36, 0.00014, 0.72);

  // Retirar la caja con elegancia tras un breve instante para dejar protagonismo a la llama
  clearTimeout(burnState.dismissTimer);
  burnState.dismissTimer = window.setTimeout(() => {
    matchbox.dismiss();
  }, 380);
}

function extinguishFlameToSmoke(sample, { fromShake = false } = {}) {
  // Asegurar que la cabeza está carbonizada y mostrar brasa viva lista para humear
  burnState.progress = Math.max(burnState.progress, 0.085);
  updateDynamicBurnVisuals(false);

  burnState.heatWarning = 0;
  burnState.shakeEnergy = 0;
  matchbox.dismiss();

  const updatedSample = physicsBody ? physicsBody.getSample() : sample;
  syncEmitterFromSample(updatedSample, { snap: true });

  stage.classList.remove('is-burning', 'is-unlit');

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(16);
  }

  // Iniciar el bucle clásico de Humo Premium® dentro de la corriente térmica ya ascendente
  smoke.startSmoking();

  const nx = updatedSample.tipX / Math.max(1, window.innerWidth);
  const ny = 1.0 - updatedSample.tipY / Math.max(1, window.innerHeight);
  if (fromShake) {
    // Al agitar para apagar, una voluta inicial lleva la inercia del gesto en el aire
    const wakeX = clamp(updatedSample.tipVx * 0.045, -36, 36);
    const wakeY = clamp(-updatedSample.tipVy * 0.035 + 24, 10, 42);
    smoke.splat(nx, ny + 0.003, wakeX, wakeY, 0.38, 0.000075, 0.82);
    phase = grabState.activeDrag ? 'dragging' : 'freefall';
  } else {
    // Al consumirse en el suelo y apagarse la llama, el hilo sedoso sube limpio por la columna térmica
    if (updatedSample.settled) {
      phase = 'smoking';
      stage.classList.remove('is-moving', 'is-grabbing');
      matchLitCanvas.style.opacity = '';
    } else {
      phase = 'freefall';
    }
  }
}

function triggerFingerBurnDrop(sample) {
  flameFX.triggerFingerBurn(sample.grabX, sample.grabY);

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate([38, 24, 60]);
  }

  resetGrabState();
  burnState.heatWarning = 0;
  burnState.shakeEnergy = 0;
  burnState.recoilLockUntil = performance.now() + 560;

  if (physicsBody) {
    physicsBody.endGrab();
    // Pequeño respingo involuntario al soltar la cerilla por quemarse los dedos
    physicsBody.vx = clamp(physicsBody.vx * 0.35 + (Math.random() - 0.5) * 210, -340, 340);
    physicsBody.vy = Math.min(physicsBody.vy * 0.3, -160);
    physicsBody.omega = (Math.random() < 0.5 ? -1 : 1) * (4.2 + Math.random() * 2.8);
  }

  phase = 'burning-freefall';
}

function checkStrikerContact(sample, dt) {
  if (!matchbox.isStrikerReady()) {
    burnState.prevHeadX = sample.headX;
    burnState.prevHeadY = sample.headY;
    return false;
  }

  const strikerRect = matchbox.getStrikerRect();
  if (!strikerRect || strikerRect.width < 10) {
    burnState.prevHeadX = sample.headX;
    burnState.prevHeadY = sample.headY;
    return false;
  }

  const prevX = burnState.prevHeadX ?? sample.headX;
  const prevY = burnState.prevHeadY ?? sample.headY;
  const curX = sample.headX;
  const curY = sample.headY;

  burnState.prevHeadX = curX;
  burnState.prevHeadY = curY;

  if (burnState.strikeSparkCooldown > 0) {
    burnState.strikeSparkCooldown = Math.max(0, burnState.strikeSparkCooldown - dt);
  }

  const hit = segmentIntersectsRect(prevX, prevY, curX, curY, strikerRect, 14, 22);
  if (!hit.hit) {
    burnState.strikeAccumDist *= Math.exp(-7.5 * dt);
    burnState.strikePeakSpeed *= Math.exp(-7.5 * dt);
    return false;
  }

  const dx = curX - prevX;
  const dy = curY - prevY;
  const segDist = Math.hypot(dx, dy);
  const segSpeed = segDist / Math.max(0.004, dt);
  const bodySpeed = Math.hypot(sample.tipVx, sample.tipVy);
  const headSpeed = Math.max(segSpeed, bodySpeed);

  burnState.strikeAccumDist += segDist;
  if (headSpeed > burnState.strikePeakSpeed) {
    burnState.strikePeakSpeed = headSpeed;
  }

  const dirX = Math.sign(dx || sample.tipVx || 1);

  // Fricción perceptible al rozar despacio la lija (chispitas + temblor táctil de la caja)
  if (segDist > 1.2 && burnState.strikeSparkCooldown <= 0) {
    matchbox.pulseScrape(dirX, clamp(headSpeed / 560, 0.25, 0.92));
    flameFX.spawnSparks(hit.cx, hit.cy, {
      count: headSpeed > 180 ? 4 : 2,
      dirX: dirX * 0.9,
      dirY: -0.45,
      speedMin: 60,
      speedMax: Math.min(260, 90 + headSpeed * 0.45),
      spread: 0.75,
      lifeMin: 0.1,
      lifeMax: 0.24,
      size: 1.2,
    });
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(5);
    }
    burnState.strikeSparkCooldown = 0.055;
  }

  // Umbral de velocidad rápida por la lija para prender la cerilla
  const fastEnough =
    (headSpeed >= 290 && burnState.strikeAccumDist >= 16) ||
    (burnState.strikePeakSpeed >= 250 && burnState.strikeAccumDist >= 32) ||
    headSpeed >= 520;

  if (fastEnough) {
    igniteMatch(sample, dirX);
    return true;
  }
  return false;
}

// =========================================================
// Coreografía inicial: generar cerilla gastada -> caída -> rebote -> humo
// =========================================================
function startMatchDrop() {
  if (!sourceColdImg || !sourceLitImg) return;

  resetGrabState();
  resetBurnState();
  flameFX.clear();
  matchbox.hide();
  freshMatchSession = null;

  // 1. Sintetizar una cerilla única (forma, desgaste, curvatura, ceniza y poros de brasa)
  const generated = generateProceduralMatch({
    coldImg: sourceColdImg,
    litImg: sourceLitImg,
    coldCanvas: matchColdCanvas,
    litCanvas: matchLitCanvas,
  });
  matchGeometry = generated.geometry;

  // 2. Elegir un punto de aterrizaje, profundidad y orientación aleatorios en el suelo
  landing = pickRandomLanding({
    vw: window.innerWidth,
    vh: window.innerHeight,
    geometry: matchGeometry,
  });
  applyLandingLayout();
  measureRestRect();

  // 3. Crear el cuerpo rígido interactivo vinculado a esta cerilla
  physicsBody = new MatchPhysicsBody({
    vw: window.innerWidth,
    vh: window.innerHeight,
    restRect,
    geometry: matchGeometry,
    flipped: landing.flipped,
    restAngle: landing.restAngle,
  });

  const restSample = physicsBody.getSample();
  syncEmitterFromSample(restSample, { snap: true });

  emberBtn.classList.remove('is-off');
  emberBtn.removeAttribute('aria-disabled');

  smoke.resetForDrop();
  smoke.seedRoomAir();

  // 4. Simular la caída física 2D con el casco real de esta cerilla
  dropSim = new MatchDropSimulation({
    vw: window.innerWidth,
    vh: window.innerHeight,
    restRect,
    geometry: matchGeometry,
    flipped: landing.flipped,
    restAngle: landing.restAngle,
  });
  dropElapsed = 0;
  settleElapsed = 0;
  phase = 'dropping';

  const initial = dropSim.sample(0);
  applyDropSample(initial);

  stage.classList.remove(
    'is-preparing',
    'is-extinguished',
    'is-grabbing',
    'is-moving',
    'is-matchbox-only',
    'is-unlit',
    'is-burning'
  );
  stage.classList.add('is-dropping');
}

function applyDropSample(sample) {
  applyMatchPose(sample, { controlEmberGlow: true });
  if (physicsBody) {
    physicsBody.syncFromPose({
      x: sample.x,
      y: sample.y,
      angle: sample.angle,
      vx: sample.vx,
      vy: sample.vy,
      omega: sample.omega,
      settled: sample.settled,
    });
    syncHitBoxFromBody();
  }
}

function finishDropAndSettle() {
  if (physicsBody && landing) {
    physicsBody.syncFromPose({
      x: physicsBody.restComX,
      y: physicsBody.restComY,
      angle: landing.restAngle,
      settled: true,
    });
    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: false });
    matchLitCanvas.style.opacity = '';
    syncEmitterFromSample(sample, { snap: true });
    syncHitBoxFromBody();
  }

  phase = 'settling';
  settleElapsed = 0;
}

function beginSmoking() {
  stage.classList.remove('is-dropping', 'is-moving', 'is-grabbing', 'is-burning', 'is-unlit');
  emberBtn.classList.remove('is-off');
  emberBtn.removeAttribute('aria-disabled');

  if (physicsBody) {
    const sample = physicsBody.getSample();
    syncEmitterFromSample(sample, { snap: true });
    syncHitBoxFromBody();
  }

  phase = 'smoking';
  smoke.startSmoking();
}

// Cargar texturas macro base y lanzar la primera cerilla procedural
Promise.all([
  loadImage('./matchstick-cold.jpg'),
  loadImage('./matchstick-lit.jpg'),
])
  .then(([cold, lit]) => {
    sourceColdImg = cold;
    sourceLitImg = lit;
    matchbox.setWoodTexture(cold);
    window.setTimeout(() => {
      if (phase === 'preparing') {
        startMatchDrop();
      }
    }, 150);
  })
  .catch((err) => {
    console.error('Error cargando texturas de la cerilla:', err);
  });

window.addEventListener('resize', () => {
  smoke.resize();
  flameFX.resize();
  applyLandingLayout();
  measureRestRect();

  if (!physicsBody) return;

  if (phase === 'dropping') {
    physicsBody.configure({
      vw: window.innerWidth,
      vh: window.innerHeight,
      restRect,
      geometry: matchGeometry,
      flipped: landing.flipped,
    });
    finishDropAndSettle();
  } else {
    physicsBody.updateViewport({
      vw: window.innerWidth,
      vh: window.innerHeight,
      restRect,
    });
    const sample = physicsBody.getSample();
    applyMatchPose(sample, {
      controlEmberGlow:
        phase === 'dragging' || phase === 'freefall' || isBurningPhase(),
      flameBoost: isBurningPhase() ? 1 : 0,
    });
    if (!isUnlitPhase() && !isBurningPhase()) {
      syncEmitterFromSample(sample, { snap: true });
    }
    syncHitBoxFromBody();
  }
});

// =========================================================
// Interacción con el humo (ratón y multitáctil)
// =========================================================
const activePointers = new Map();

function toNormalizedCoords(clientX, clientY) {
  return {
    x: clientX / window.innerWidth,
    y: 1.0 - clientY / window.innerHeight,
  };
}

function feedSmokePointerMove(e, { forcePassive = false } = {}) {
  const pos = toNormalizedCoords(e.clientX, e.clientY);
  let pointer = activePointers.get(e.pointerId);

  if (!pointer) {
    if (e.pointerType !== 'mouse') return;
    pointer = { x: pos.x, y: pos.y, isDown: false, pointerType: 'mouse' };
    activePointers.set(e.pointerId, pointer);
    return;
  }

  const dx = pos.x - pointer.x;
  const dy = pos.y - pointer.y;
  pointer.x = pos.x;
  pointer.y = pos.y;

  if (Math.abs(dx) + Math.abs(dy) < 0.0001) return;

  const scale =
    !forcePassive && (pointer.isDown || pointer.pointerType === 'touch') ? 1.0 : 0.45;
  smoke.splatInteraction(pos.x, pos.y, dx * scale, dy * scale);
}

canvas.addEventListener('pointerdown', (e) => {
  const pos = toNormalizedCoords(e.clientX, e.clientY);
  activePointers.set(e.pointerId, {
    x: pos.x,
    y: pos.y,
    isDown: true,
    pointerType: e.pointerType,
  });
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === grabState.pointerId) return;
  feedSmokePointerMove(e);
});

function releasePointer(e) {
  const pointer = activePointers.get(e.pointerId);
  if (!pointer) return;
  if (pointer.pointerType === 'mouse') {
    pointer.isDown = false;
  } else {
    activePointers.delete(e.pointerId);
  }
}

window.addEventListener('pointerup', releasePointer);
window.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('pointerleave', (e) => {
  activePointers.delete(e.pointerId);
});

// =========================================================
// Agarrar, mover y soltar la cerilla (ratón y pantalla táctil)
// + toque/clic corto para apagar la brasa en estado humeante
// =========================================================
const DRAG_THRESHOLD_PX = 6;
const HOLD_TO_GRAB_MS = 220;

const grabState = {
  pointerId: null,
  startX: 0,
  startY: 0,
  lastTime: 0,
  activeDrag: false,
  holdTimer: null,
  wasSmokingAtDown: false,
};

let suppressNextClick = false;
let suppressClickTimer = null;

function armSuppressNextClick() {
  suppressNextClick = true;
  clearTimeout(suppressClickTimer);
  suppressClickTimer = window.setTimeout(() => {
    suppressNextClick = false;
  }, 80);
}

function resetGrabState() {
  clearTimeout(grabState.holdTimer);
  grabState.holdTimer = null;
  if (grabState.pointerId !== null) {
    try {
      emberBtn.releasePointerCapture(grabState.pointerId);
    } catch {
      // El puntero ya no está capturado
    }
  }
  grabState.pointerId = null;
  grabState.activeDrag = false;
  grabState.wasSmokingAtDown = false;
  stage.classList.remove('is-grabbing');
}

function activateMatchGrab(clientX, clientY) {
  if (!physicsBody || grabState.activeDrag) return;
  clearTimeout(grabState.holdTimer);
  grabState.holdTimer = null;
  grabState.activeDrag = true;

  if (isUnlitPhase()) {
    phase = 'unlit-dragging';
    stage.classList.add('is-grabbing', 'is-moving');
    physicsBody.beginGrab(clientX, clientY, {
      grabLocalFrac: 0.2,
      holdAngle: -0.18,
    });
    const sample = physicsBody.getSample();
    burnState.prevHeadX = sample.headX;
    burnState.prevHeadY = sample.headY;
    return;
  }

  if (isBurningPhase()) {
    phase = 'burning-dragging';
    stage.classList.add('is-grabbing', 'is-moving');
    physicsBody.beginGrab(clientX, clientY);
    const sample = physicsBody.getSample();
    burnState.prevTipVx = sample.tipVx;
    burnState.prevTipVy = sample.tipVy;
    burnState.shakeEnergy = 0;
    return;
  }

  // Si se atrapa durante la caída inicial o el asentado, encender el humo de inmediato
  if (phase === 'dropping' || phase === 'settling') {
    stage.classList.remove('is-dropping');
    const currentSample = physicsBody.getSample();
    syncEmitterFromSample(currentSample, { snap: true });
    if (!smoke.isLit) {
      smoke.startSmoking();
    }
  }

  phase = 'dragging';
  stage.classList.add('is-grabbing', 'is-moving');
  physicsBody.beginGrab(clientX, clientY);
}

emberBtn.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  if (
    !physicsBody ||
    phase === 'preparing' ||
    phase === 'extinguished' ||
    phase === 'box-closed' ||
    phase === 'box-open'
  ) {
    return;
  }
  if (performance.now() < burnState.recoilLockUntil) return;
  // Si cayó al suelo ya muy consumida/ardiendo, dejar que termine de consumirse en el suelo
  if (phase === 'burning-floor' && burnState.progress >= 0.5) return;
  if (grabState.pointerId !== null) return;

  e.stopPropagation();

  grabState.pointerId = e.pointerId;
  grabState.startX = e.clientX;
  grabState.startY = e.clientY;
  grabState.lastTime = performance.now();
  grabState.activeDrag = false;
  grabState.wasSmokingAtDown = phase === 'smoking';

  try {
    emberBtn.setPointerCapture(e.pointerId);
  } catch {
    // Fallback sin captura explícita
  }

  // Sin umbral si está en el aire, sin encender o ardiendo activamente
  if (
    phase === 'dropping' ||
    phase === 'settling' ||
    phase === 'freefall' ||
    isUnlitPhase() ||
    isBurningPhase()
  ) {
    activateMatchGrab(e.clientX, e.clientY);
    return;
  }

  // Si está humeando en reposo, mantener pulsado brevemente permite levantarla suavemente
  clearTimeout(grabState.holdTimer);
  grabState.holdTimer = window.setTimeout(() => {
    if (grabState.pointerId === e.pointerId && !grabState.activeDrag) {
      activateMatchGrab(grabState.startX, grabState.startY);
    }
  }, HOLD_TO_GRAB_MS);
});

emberBtn.addEventListener('pointermove', (e) => {
  // Al pasar el ratón por encima sin agarrar, permitir que el humo reaccione suavemente
  if (e.pointerType === 'mouse' && grabState.pointerId === null) {
    feedSmokePointerMove(e, { forcePassive: true });
  }
});

window.addEventListener('pointermove', (e) => {
  if (grabState.pointerId === null || e.pointerId !== grabState.pointerId) return;

  const now = performance.now();
  const dt = Math.max(0.001, (now - grabState.lastTime) / 1000);
  grabState.lastTime = now;

  if (!grabState.activeDrag) {
    const moved = Math.hypot(e.clientX - grabState.startX, e.clientY - grabState.startY);
    if (moved < DRAG_THRESHOLD_PX) return;
    activateMatchGrab(grabState.startX, grabState.startY);
  }

  physicsBody.updateGrabTarget(e.clientX, e.clientY, dt);
});

function finishGrabPointer(e, { cancelled = false } = {}) {
  if (grabState.pointerId === null || e.pointerId !== grabState.pointerId) return;

  const wasActiveDrag = grabState.activeDrag;
  const wasSmokingAtDown = grabState.wasSmokingAtDown;

  resetGrabState();

  if (wasActiveDrag) {
    armSuppressNextClick();
    if (physicsBody) {
      physicsBody.endGrab();
      if (phase === 'unlit-dragging') {
        phase = 'unlit-freefall';
      } else if (phase === 'burning-dragging') {
        burnState.heatWarning = 0;
        burnState.shakeEnergy = 0;
        phase = 'burning-freefall';
      } else {
        phase = 'freefall';
      }
    }
    return;
  }

  if (!cancelled && wasSmokingAtDown) {
    armSuppressNextClick();
    handleExtinguish();
  }
}

window.addEventListener('pointerup', (e) => {
  finishGrabPointer(e, { cancelled: false });
});

window.addEventListener('pointercancel', (e) => {
  finishGrabPointer(e, { cancelled: true });
});

window.addEventListener('blur', () => {
  if (grabState.pointerId === null) return;
  const wasActiveDrag = grabState.activeDrag;
  resetGrabState();
  if (wasActiveDrag && physicsBody) {
    physicsBody.endGrab();
    if (phase === 'unlit-dragging') {
      phase = 'unlit-freefall';
    } else if (phase === 'burning-dragging') {
      burnState.heatWarning = 0;
      phase = 'burning-freefall';
    } else {
      phase = 'freefall';
    }
  }
});

// Respaldo de teclado (Enter / Espacio) y clic programático accesible
emberBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  handleExtinguish();
});

// =========================================================
// Apagado de la brasa de la cerilla y remanente final
// =========================================================
let remnantTimer = null;

function handleExtinguish() {
  if (phase !== 'smoking' || !smoke.isLit) return;

  resetGrabState();

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(18);
  }

  phase = 'extinguished';
  smoke.extinguish();
  emberBtn.classList.add('is-off');
  emberBtn.setAttribute('aria-disabled', 'true');
  stage.classList.remove('is-grabbing', 'is-moving', 'is-burning', 'is-unlit');
  stage.classList.add('is-extinguished');

  clearTimeout(remnantTimer);
  remnantTimer = window.setTimeout(() => {
    remnant.classList.add('is-visible');
    remnant.setAttribute('aria-hidden', 'false');
  }, 5600);
}

function handleReignite() {
  clearTimeout(remnantTimer);
  remnant.classList.remove('is-visible');
  remnant.setAttribute('aria-hidden', 'true');

  // Al recargar reserva, aparece la caja de cerillas Humo Premium®
  startMatchboxRitual();
}

reigniteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  handleReignite();
});

// =========================================================
// Bucle de renderizado principal
// =========================================================
let lastTime = performance.now();

function animate(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  smoke.resize();
  flameFX.resize();

  let activeFlame = null;
  let activeHeatWarning = null;

  if (phase === 'dropping' && dropSim) {
    dropElapsed += dt;
    const sample = dropSim.sample(dropElapsed);
    applyDropSample(sample);

    if (dropSim.duration - dropElapsed < 1.0) {
      smoke.injectThermalDraft(dt);
    }

    if (sample.settled) {
      finishDropAndSettle();
    }
  } else if (phase === 'settling') {
    settleElapsed += dt;
    smoke.injectThermalDraft(dt);
    if (settleElapsed >= POST_LAND_DELAY) {
      beginSmoking();
    }
  } else if ((phase === 'dragging' || phase === 'freefall') && physicsBody) {
    physicsBody.step(dt);
    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: true });
    syncEmitterFromSample(sample);
    syncHitBoxFromBody();

    if (phase === 'freefall' && sample.settled) {
      phase = 'smoking';
      stage.classList.remove('is-moving', 'is-grabbing');
      matchLitCanvas.style.opacity = '';
    }
  } else if ((phase === 'unlit-dragging' || phase === 'unlit-freefall') && physicsBody) {
    physicsBody.step(dt);
    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: false });
    syncHitBoxFromBody();

    if (phase === 'unlit-dragging') {
      checkStrikerContact(sample, dt);
    } else if (phase === 'unlit-freefall' && sample.settled) {
      phase = 'unlit-rest';
      stage.classList.remove('is-moving', 'is-grabbing');
    }
  } else if (phase === 'burning-dragging' && physicsBody) {
    // Temblor sutil cuando la llama se acerca peligrosamente a los dedos
    if (burnState.heatWarning > 0.15) {
      physicsBody.holdBaseAngle += Math.sin(now * 0.048) * burnState.heatWarning * 0.008;
    }

    physicsBody.step(dt);
    const sample = physicsBody.getSample();

    burnState.litElapsed += dt;
    burnState.holdLitElapsed += dt;

    // La combustión avanza ligeramente más rápido si la punta mira hacia abajo
    const tipDownFactor = Math.sin(sample.angle) > 0.25 ? 1.16 : 1.0;
    burnState.progress = Math.min(
      burnState.maxBurn,
      burnState.progress + dt * 0.082 * tipDownFactor
    );

    if (burnState.progress - burnState.lastRenderedProgress >= 0.0065) {
      updateDynamicBurnVisuals(true);
    }

    const latestSample = physicsBody.getSample();
    applyMatchPose(latestSample, { controlEmberGlow: true, flameBoost: 1 });
    syncEmitterFromSample(latestSample);
    smoke.injectThermalDraft(dt);
    syncHitBoxFromBody();

    // 1. Detección de agitación para apagar la llama (con margen inicial tras el raspado)
    let extinguishedByShake = false;
    if (burnState.litElapsed > 0.42) {
      const tipSpeed = Math.hypot(latestSample.tipVx, latestSample.tipVy);
      const prevSpeed = Math.hypot(burnState.prevTipVx, burnState.prevTipVy);
      burnState.shakeEnergy *= Math.exp(-3.1 * dt);

      if (tipSpeed > 520) {
        burnState.shakeEnergy += ((tipSpeed - 520) / 780) * dt * 2.25;
      }
      if (tipSpeed > 330 && prevSpeed > 330) {
        const dot =
          (latestSample.tipVx * burnState.prevTipVx +
            latestSample.tipVy * burnState.prevTipVy) /
          (tipSpeed * prevSpeed);
        if (dot < -0.22) {
          burnState.shakeEnergy += 0.38;
        }
      }

      if (burnState.shakeEnergy >= 1.0) {
        extinguishedByShake = true;
        extinguishFlameToSmoke(latestSample, { fromShake: true });
      }
    }
    burnState.prevTipVx = latestSample.tipVx;
    burnState.prevTipVy = latestSample.tipVy;

    // 2. Detección de quemadura en los dedos por sujetarla sin soltarla
    if (!extinguishedByShake) {
      const shaftBurn = clamp((burnState.progress - 0.03) / 0.85, 0, 0.82);
      const woodEnd = 1 - shaftBurn;
      const distToFingers = woodEnd - latestSample.grabFrac;

      const timeHeat = clamp((burnState.holdLitElapsed - 4.7) / 1.35, 0, 1);
      const proxHeat = clamp((0.26 - distToFingers) / 0.15, 0, 1);
      burnState.heatWarning = Math.max(timeHeat, proxHeat);

      if (burnState.heatWarning >= 1.0 || burnState.progress >= burnState.maxBurn - 0.05) {
        triggerFingerBurnDrop(latestSample);
        activeFlame = {
          x: latestSample.burnFrontX,
          y: latestSample.burnFrontY,
          vx: latestSample.tipVx,
          vy: latestSample.tipVy,
          burnProgress: burnState.progress,
          maxBurn: burnState.maxBurn,
          shakeStress: 0.2,
          onFloor: false,
        };
      } else {
        activeFlame = {
          x: latestSample.burnFrontX,
          y: latestSample.burnFrontY,
          vx: latestSample.tipVx,
          vy: latestSample.tipVy,
          burnProgress: burnState.progress,
          maxBurn: burnState.maxBurn,
          shakeStress: clamp(burnState.shakeEnergy, 0, 1),
          onFloor: false,
        };
        if (burnState.heatWarning > 0.08) {
          activeHeatWarning = {
            x: latestSample.grabX,
            y: latestSample.grabY,
            level: burnState.heatWarning,
          };
        }
      }
    }
  } else if ((phase === 'burning-freefall' || phase === 'burning-floor') && physicsBody) {
    if (phase === 'burning-freefall') {
      physicsBody.step(dt);
    }

    burnState.litElapsed += dt;
    const floorBurnRate = phase === 'burning-floor' ? 0.105 : 0.085;
    burnState.progress = Math.min(burnState.maxBurn, burnState.progress + dt * floorBurnRate);

    if (burnState.progress - burnState.lastRenderedProgress >= 0.0065) {
      updateDynamicBurnVisuals(true);
    }

    const sample = physicsBody.getSample();
    applyMatchPose(sample, { controlEmberGlow: true, flameBoost: 1 });
    syncEmitterFromSample(sample);
    smoke.injectThermalDraft(dt);
    syncHitBoxFromBody();

    // Chispitas breves al rebotar encendida contra el suelo
    if (sample.impactFlash > 0.35 && burnState.prevImpactFlash <= 0.35) {
      flameFX.spawnSparks(sample.burnFrontX, sample.burnFrontY, {
        count: 5,
        dirX: Math.sign(sample.vx || 1) * 0.4,
        dirY: -1,
        speedMin: 60,
        speedMax: 180,
        spread: 1.2,
        lifeMin: 0.14,
        lifeMax: 0.34,
        size: 1.2,
      });
    }
    burnState.prevImpactFlash = sample.impactFlash;

    if (phase === 'burning-freefall' && sample.settled) {
      phase = 'burning-floor';
      stage.classList.remove('is-moving', 'is-grabbing');
    }

    if (burnState.progress >= burnState.maxBurn) {
      extinguishFlameToSmoke(sample, { fromShake: false });
    } else {
      activeFlame = {
        x: sample.burnFrontX,
        y: sample.burnFrontY,
        vx: sample.tipVx,
        vy: sample.tipVy,
        burnProgress: burnState.progress,
        maxBurn: burnState.maxBurn,
        shakeStress: 0,
        onFloor: phase === 'burning-floor',
      };
    }
  }

  smoke.step(dt);
  smoke.render();
  flameFX.render({
    dt,
    flame: activeFlame,
    heatWarning: activeHeatWarning,
  });

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
