import { MatchSmoke } from './smoke.js';
import { generateProceduralMatch } from './matchGenerator.js';
import {
  MatchDropSimulation,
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

function applyRestTransform() {
  if (!landing) return;
  matchScene.style.transform = `translateX(-50%) rotate(${landing.restAngle.toFixed(4)}rad)`;
}

function syncEmitterPosition() {
  if (!matchGeometry) return;
  const rect = restRect || measureRestRect();
  const flipped = Boolean(landing && landing.flipped);
  const restAngle = landing ? landing.restAngle : 0;
  const { comU, comV, tipU, tipV, stickLeftU, stickRightU, stickTopV, stickBotV } =
    getMatchMetrics(matchGeometry, flipped);

  // Posición exacta de la punta incandescente incluyendo la ligera inclinación de reposo
  const comX = rect.left + rect.width * comU;
  const comY = rect.top + rect.height * comV;
  const relTipX = (tipU - comU) * rect.width;
  const relTipY = (tipV - comV) * rect.height;
  const c = Math.cos(restAngle);
  const s = Math.sin(restAngle);
  const tipX = comX + relTipX * c - relTipY * s;
  const tipY = comY + relTipX * s + relTipY * c;

  const nx = tipX / window.innerWidth;
  // En WebGL, Y=0 es el borde inferior y Y=1 el superior
  const ny = 1.0 - tipY / window.innerHeight;
  smoke.setEmitterPosition(nx, ny);

  // Área clicable adaptada al tamaño real de esta cerilla (con margen cómodo en móvil)
  const pad = 28;
  const stickLeftPx = rect.left + rect.width * stickLeftU;
  const stickTopPx = rect.top + rect.height * stickTopV;
  const stickWidthPx = rect.width * (stickRightU - stickLeftU);
  const stickHeightPx = rect.height * (stickBotV - stickTopV);

  emberBtn.style.left = `${stickLeftPx - pad}px`;
  emberBtn.style.top = `${stickTopPx - pad}px`;
  emberBtn.style.width = `${stickWidthPx + pad * 2}px`;
  emberBtn.style.height = `${stickHeightPx + pad * 2}px`;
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

function syncRestFloor() {
  if (!matchGeometry) return;
  const rect = restRect || measureRestRect();
  const flipped = Boolean(landing && landing.flipped);
  const restAngle = landing ? landing.restAngle : 0;
  const { comU, comV, tipU, tipV, stickLeftU, stickRightU, floorV } = getMatchMetrics(
    matchGeometry,
    flipped
  );

  const minX = rect.left + rect.width * stickLeftU;
  const maxX = rect.left + rect.width * stickRightU;

  const comX = rect.left + rect.width * comU;
  const comY = rect.top + rect.height * comV;
  const relTipX = (tipU - comU) * rect.width;
  const relTipY = (tipV - comV) * rect.height;
  const c = Math.cos(restAngle);
  const s = Math.sin(restAngle);
  const tipX = comX + relTipX * c - relTipY * s;
  const tipY = comY + relTipX * s + relTipY * c;
  const floorY = rect.top + rect.height * floorV;
  const tipHeight = Math.max(0, floorY - tipY);

  updateFloorEffects({
    midX: (minX + maxX) * 0.5,
    spanWidth: maxX - minX,
    height: 0,
    tipX,
    tipHeight,
    impactFlash: 0,
  });
}

// =========================================================
// Coreografía: generar cerilla única -> caída -> rebote -> humo
// =========================================================
const POST_LAND_DELAY = 0.22;

let phase = 'preparing'; // 'preparing' | 'dropping' | 'settling' | 'smoking' | 'extinguished'
let dropSim = null;
let dropElapsed = 0;
let settleElapsed = 0;

function startMatchDrop() {
  if (!sourceColdImg || !sourceLitImg) return;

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
  syncEmitterPosition();

  emberBtn.classList.add('is-off');
  emberBtn.setAttribute('aria-disabled', 'true');

  smoke.resetForDrop();
  smoke.seedRoomAir();

  // 3. Simular la caída física 2D con el casco real de esta cerilla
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

  stage.classList.remove('is-preparing', 'is-extinguished');
  stage.classList.add('is-dropping');
}

function applyDropSample(sample) {
  matchScene.style.transform = `translateX(-50%) translate3d(${sample.dx.toFixed(2)}px, ${sample.dy.toFixed(2)}px, 0) rotate(${sample.angle.toFixed(4)}rad)`;

  const emberOpacity = Math.min(1, 0.74 + sample.impactFlash * 0.26);
  matchLitCanvas.style.opacity = emberOpacity.toFixed(3);

  updateFloorEffects(sample);
}

function finishDropAndSettle() {
  applyRestTransform();
  matchLitCanvas.style.opacity = '';
  measureRestRect();
  syncEmitterPosition();
  syncRestFloor();

  phase = 'settling';
  settleElapsed = 0;
}

function beginSmoking() {
  stage.classList.remove('is-dropping');
  emberBtn.classList.remove('is-off');
  emberBtn.removeAttribute('aria-disabled');

  const tipRect = matchTip.getBoundingClientRect();
  const cx = tipRect.left + tipRect.width * 0.5;
  const cy = tipRect.top + tipRect.height * 0.5;
  smoke.setEmitterPosition(cx / window.innerWidth, 1.0 - cy / window.innerHeight);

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

  if (phase === 'dropping') {
    finishDropAndSettle();
  } else if (phase === 'smoking' || phase === 'settling') {
    applyRestTransform();
    syncEmitterPosition();
    syncRestFloor();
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

  const scale = pointer.isDown || pointer.pointerType === 'touch' ? 1.0 : 0.45;
  smoke.splatInteraction(pos.x, pos.y, dx * scale, dy * scale);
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
// Apagado de la brasa de la cerilla y remanente final
// =========================================================
let remnantTimer = null;

function handleExtinguish() {
  if (phase !== 'smoking' || !smoke.isLit) return;

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(18);
  }

  phase = 'extinguished';
  smoke.extinguish();
  emberBtn.classList.add('is-off');
  emberBtn.setAttribute('aria-disabled', 'true');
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

emberBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  handleExtinguish();
});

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
  }

  smoke.step(dt);
  smoke.render();

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
