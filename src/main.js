import { MatchSmoke } from './smoke.js';
import {
  MatchDropSimulation,
  MATCH_IMG,
  MATCH_FLOOR_V,
} from './matchDrop.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('smoke-canvas');
const matchScene = document.getElementById('match-scene');
const matchLitImg = matchScene.querySelector('.match-scene__lit');
const matchColdImg = matchScene.querySelector('.match-scene__cold');
const matchSlate = document.getElementById('match-slate');
const matchShadow = document.getElementById('match-shadow');
const matchEmberReflect = document.getElementById('match-ember-reflect');
const emberBtn = document.getElementById('ember-source');
const matchTip = document.getElementById('match-tip');
const remnant = document.getElementById('remnant');
const reigniteBtn = document.getElementById('reignite-btn');

const smoke = new MatchSmoke(canvas, { startLit: false });

// =========================================================
// Geometría de reposo, suelo dinámico y posición del emisor
// =========================================================
let restRect = null;

function measureRestRect() {
  const prevTransform = matchScene.style.transform;
  matchScene.style.transform = '';
  const rect = matchScene.getBoundingClientRect();
  matchScene.style.transform = prevTransform;
  restRect = rect;
  return rect;
}

function syncEmitterPosition() {
  const rect = restRect || measureRestRect();
  const tipX = rect.left + rect.width * (MATCH_IMG.TIP_X / MATCH_IMG.WIDTH);
  const tipY = rect.top + rect.height * (MATCH_IMG.TIP_Y / MATCH_IMG.HEIGHT);

  const nx = tipX / window.innerWidth;
  // En WebGL, Y=0 es el borde inferior y Y=1 el superior
  const ny = 1.0 - tipY / window.innerHeight;
  smoke.setEmitterPosition(nx, ny);

  // Alinear el área clicable sobre la cerilla con margen cómodo para móvil
  const pad = 28;
  emberBtn.style.left = `${rect.left + rect.width * 0.07 - pad}px`;
  emberBtn.style.top = `${rect.top + rect.height * 0.64 - pad}px`;
  emberBtn.style.width = `${rect.width * 0.48 + pad * 2}px`;
  emberBtn.style.height = `${rect.height * 0.20 + pad * 2}px`;
}

function updateFloorEffects({ midX, spanWidth, height, tipX, tipHeight, impactFlash }) {
  if (!restRect) return;

  const floorY = restRect.top + restRect.height * MATCH_FLOOR_V;
  const proximity = Math.exp(-height / 155);
  const tipProximity = Math.exp(-tipHeight / 65);

  // Brillo sutil de pizarra iluminado por la cercanía de la cerilla al suelo
  const slateW = Math.max(150, restRect.width * 1.25);
  const slateH = Math.max(22, restRect.height * 0.30);
  matchSlate.style.width = `${slateW.toFixed(1)}px`;
  matchSlate.style.height = `${slateH.toFixed(1)}px`;
  matchSlate.style.transform = `translate3d(${(midX - slateW * 0.5).toFixed(1)}px, ${(floorY - slateH * 0.38).toFixed(1)}px, 0)`;
  matchSlate.style.opacity = (proximity * 0.92).toFixed(3);

  // Sombra de contacto física bajo la cerilla: más ancha y tenue en altura, nítida al apoyar
  const spread = 1.0 + Math.min(0.65, height / 260);
  const shadowW = Math.max(36, spanWidth * 1.06 * spread);
  const shadowH = Math.max(7, (9 + Math.min(10, height * 0.045)));
  matchShadow.style.width = `${shadowW.toFixed(1)}px`;
  matchShadow.style.height = `${shadowH.toFixed(1)}px`;
  matchShadow.style.transform = `translate3d(${(midX - shadowW * 0.5).toFixed(1)}px, ${(floorY - shadowH * 0.42).toFixed(1)}px, 0)`;
  matchShadow.style.opacity = (proximity * 0.95).toFixed(3);

  // Reflejo cálido anaranjado de la cabeza incandescente sobre la pizarra oscura
  const emberSpread = 1.0 + Math.min(0.8, tipHeight / 140);
  const emberW = Math.max(34, restRect.width * 0.32 * emberSpread);
  const emberH = Math.max(10, restRect.height * 0.16 * emberSpread);
  matchEmberReflect.style.width = `${emberW.toFixed(1)}px`;
  matchEmberReflect.style.height = `${emberH.toFixed(1)}px`;
  matchEmberReflect.style.transform = `translate3d(${(tipX - emberW * 0.5).toFixed(1)}px, ${(floorY - emberH * 0.35).toFixed(1)}px, 0)`;
  matchEmberReflect.style.opacity = Math.min(
    1,
    tipProximity * (0.78 + impactFlash * 0.45)
  ).toFixed(3);
}

function syncRestFloor() {
  const rect = restRect || measureRestRect();
  const pxScale = rect.width / MATCH_IMG.WIDTH;
  const minX = rect.left + 110 * pxScale;
  const maxX = rect.left + 720 * pxScale;
  const tipX = rect.left + MATCH_IMG.TIP_X * pxScale;
  const tipHeight = (MATCH_IMG.FLOOR_Y - MATCH_IMG.TIP_Y) * pxScale;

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
// Coreografía de caída realista -> rebote -> emisión de humo
// =========================================================
const POST_LAND_DELAY = 0.22; // Pausa breve tras detenerse antes de que empiece a salir humo

let phase = 'preparing'; // 'preparing' | 'dropping' | 'settling' | 'smoking' | 'extinguished'
let dropSim = null;
let dropElapsed = 0;
let settleElapsed = 0;

function startMatchDrop() {
  measureRestRect();
  syncEmitterPosition();

  // Desactivar clic de apagado mientras la cerilla cae
  emberBtn.classList.add('is-off');
  emberBtn.setAttribute('aria-disabled', 'true');

  smoke.resetForDrop();
  smoke.seedRoomAir();

  dropSim = new MatchDropSimulation({
    vw: window.innerWidth,
    vh: window.innerHeight,
    restRect,
  });
  dropElapsed = 0;
  settleElapsed = 0;
  phase = 'dropping';

  // Posicionar el primer fotograma fuera de pantalla antes de revelar el elemento
  const initial = dropSim.sample(0);
  applyDropSample(initial);

  stage.classList.remove('is-preparing', 'is-extinguished');
  stage.classList.add('is-dropping');
}

function applyDropSample(sample) {
  matchScene.style.transform = `translateX(-50%) translate3d(${sample.dx.toFixed(2)}px, ${sample.dy.toFixed(2)}px, 0) rotate(${sample.angle.toFixed(4)}rad)`;

  // Brasa suavemente encendida durante la caída con destello sutil al golpear la pizarra
  const emberOpacity = Math.min(1, 0.74 + sample.impactFlash * 0.26);
  matchLitImg.style.opacity = emberOpacity.toFixed(3);

  updateFloorEffects(sample);
}

function finishDropAndSettle() {
  matchScene.style.transform = '';
  matchLitImg.style.opacity = '';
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

  // Re-sincronizar con el DOM exacto del tip una vez en reposo
  const tipRect = matchTip.getBoundingClientRect();
  const cx = tipRect.left + tipRect.width * 0.5;
  const cy = tipRect.top + tipRect.height * 0.5;
  smoke.setEmitterPosition(cx / window.innerWidth, 1.0 - cy / window.innerHeight);

  phase = 'smoking';
  smoke.startSmoking();
}

function decodeImageSafe(img) {
  if (!img) return Promise.resolve();
  if (typeof img.decode === 'function') {
    return img.decode().catch(() => {});
  }
  if (img.complete) return Promise.resolve();
  return new Promise((resolve) => {
    img.addEventListener('load', resolve, { once: true });
    img.addEventListener('error', resolve, { once: true });
  });
}

// Esperar a que las imágenes estén decodificadas (con tope breve) para no mostrar saltos
Promise.race([
  Promise.all([decodeImageSafe(matchColdImg), decodeImageSafe(matchLitImg)]),
  new Promise((resolve) => window.setTimeout(resolve, 450)),
]).then(() => {
  // Pausa breve de 160 ms sobre el vacío negro antes de soltar la cerilla
  window.setTimeout(() => {
    if (phase === 'preparing') {
      startMatchDrop();
    }
  }, 160);
});

window.addEventListener('resize', () => {
  smoke.resize();
  measureRestRect();
  syncEmitterPosition();

  if (phase === 'dropping') {
    finishDropAndSettle();
  } else if (phase === 'smoking' || phase === 'settling') {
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

  // Al recargar reserva, cae una nueva cerilla desde una dirección aleatoria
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

    // Precalentar la corriente invisible ascendente durante el último segundo de caída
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
