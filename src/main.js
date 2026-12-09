import { MatchSmoke } from './smoke.js';
import { generateProceduralMatch } from './matchGenerator.js';
import {
  MatchDropSimulation,
  MatchPhysicsBody,
  getBaseSceneWidth,
  getMatchMetrics,
  pickRandomLanding,
} from './matchDrop.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('smoke-canvas');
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

function updateFloorEffects({ midX, spanWidth, height, tipX, tipHeight, impactFlash }) {
  if (!restRect || !matchGeometry) return;

  const floorV = matchGeometry.floorY / matchGeometry.height;
  const floorY = restRect.top + restRect.height * floorV;
  const proximity = Math.exp(-height / 155);
  const tipProximity = Math.exp(-tipHeight / 65);

  // Brillo sutil de pizarra iluminado por la cercanía de la cerilla al suelo
  const slateW = Math.max(130, spanWidth * 2.1);
  const slateH = Math.max(18, restRect.height * 0.42);
  matchSlate.style.width = `${slateW.toFixed(1)}px`;
  matchSlate.style.height = `${slateH.toFixed(1)}px`;
  matchSlate.style.transform = `translate3d(${(midX - slateW * 0.5).toFixed(1)}px, ${(floorY - slateH * 0.42).toFixed(1)}px, 0)`;
  matchSlate.style.opacity = (proximity * 0.92).toFixed(3);

  // Sombra de contacto física bajo la cerilla
  const spread = 1.0 + Math.min(0.65, height / 260);
  const shadowW = Math.max(36, spanWidth * 1.08 * spread);
  const shadowH = Math.max(7, 9 + Math.min(10, height * 0.045));
  matchShadow.style.width = `${shadowW.toFixed(1)}px`;
  matchShadow.style.height = `${shadowH.toFixed(1)}px`;
  matchShadow.style.transform = `translate3d(${(midX - shadowW * 0.5).toFixed(1)}px, ${(floorY - shadowH * 0.44).toFixed(1)}px, 0)`;
  matchShadow.style.opacity = (proximity * 0.95).toFixed(3);

  // Reflejo cálido anaranjado de la cabeza incandescente sobre la pizarra oscura
  const emberSpread = 1.0 + Math.min(0.8, tipHeight / 140);
  const emberW = Math.max(30, restRect.width * 0.42 * emberSpread);
  const emberH = Math.max(10, restRect.height * 0.26 * emberSpread);
  matchEmberReflect.style.width = `${emberW.toFixed(1)}px`;
  matchEmberReflect.style.height = `${emberH.toFixed(1)}px`;
  matchEmberReflect.style.transform = `translate3d(${(tipX - emberW * 0.5).toFixed(1)}px, ${(floorY - emberH * 0.36).toFixed(1)}px, 0)`;
  matchEmberReflect.style.opacity = Math.min(
    1,
    tipProximity * (0.78 + impactFlash * 0.45)
  ).toFixed(3);
}

function applyMatchPose(sample, { controlEmberGlow = false } = {}) {
  matchScene.style.transform = `translateX(-50%) translate3d(${sample.dx.toFixed(2)}px, ${sample.dy.toFixed(2)}px, 0) rotate(${sample.angle.toFixed(4)}rad)`;

  if (controlEmberGlow) {
    // Al agitar la cerilla en el aire o rebotar contra el suelo, el oxígeno aviva ligeramente la brasa
    const airFanGlow = Math.min(0.24, ((sample.speed || 0) / 1100) * 0.24);
    const impactGlow = (sample.impactFlash || 0) * 0.26;
    const emberOpacity = Math.min(1, 0.76 + Math.max(impactGlow, airFanGlow));
    matchLitCanvas.style.opacity = emberOpacity.toFixed(3);
  }

  updateFloorEffects(sample);
}

// =========================================================
// Coreografía: generar cerilla única -> caída -> rebote -> humo / agarre libre
// =========================================================
const POST_LAND_DELAY = 0.22;

// 'preparing' | 'dropping' | 'settling' | 'smoking' | 'dragging' | 'freefall' | 'extinguished'
let phase = 'preparing';
let dropSim = null;
let dropElapsed = 0;
let settleElapsed = 0;

function startMatchDrop() {
  if (!sourceColdImg || !sourceLitImg) return;

  resetGrabState();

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

  stage.classList.remove('is-preparing', 'is-extinguished', 'is-grabbing', 'is-moving');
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
  stage.classList.remove('is-dropping', 'is-moving', 'is-grabbing');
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
      controlEmberGlow: phase === 'dragging' || phase === 'freefall',
    });
    syncEmitterFromSample(sample, { snap: true });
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
// + toque/clic corto para apagar la brasa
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
  if (!physicsBody || phase === 'preparing' || phase === 'extinguished') return;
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

  // Si la cerilla está en el aire o rebotando, atraparla al instante sin umbral
  if (phase === 'dropping' || phase === 'settling' || phase === 'freefall') {
    activateMatchGrab(e.clientX, e.clientY);
    return;
  }

  // Si está en reposo, mantener pulsado brevemente también permite levantarla suavemente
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
      phase = 'freefall';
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
    phase = 'freefall';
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
  stage.classList.remove('is-grabbing', 'is-moving');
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

  // Al recargar reserva, se genera una cerilla nueva con forma, desgaste y caída distintos
  startMatchDrop();
}

reigniteBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  handleReignite();
});

// =========================================================
// Bucle de renderizado
// =========================================================
let lastTime = performance.now();

function animate(now) {
  const dt = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;

  smoke.resize();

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
  }

  smoke.step(dt);
  smoke.render();

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
