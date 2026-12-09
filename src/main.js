import { MatchSmoke } from './smoke.js';

const stage = document.getElementById('stage');
const canvas = document.getElementById('smoke-canvas');
const matchScene = document.getElementById('match-scene');
const emberBtn = document.getElementById('ember-source');
const matchTip = document.getElementById('match-tip');
const remnant = document.getElementById('remnant');
const reigniteBtn = document.getElementById('reignite-btn');

const smoke = new MatchSmoke(canvas);

function syncEmitterPosition() {
  const tipRect = matchTip.getBoundingClientRect();
  const cx = tipRect.left + tipRect.width * 0.5;
  const cy = tipRect.top + tipRect.height * 0.5;
  const nx = cx / window.innerWidth;
  // En WebGL, Y=0 es el borde inferior y Y=1 el superior
  const ny = 1.0 - cy / window.innerHeight;
  smoke.setEmitterPosition(nx, ny);

  // Alinear el área clicable sobre la cerilla con margen cómodo para móvil
  const sceneRect = matchScene.getBoundingClientRect();
  const pad = 28;
  emberBtn.style.left = `${sceneRect.left + sceneRect.width * 0.07 - pad}px`;
  emberBtn.style.top = `${sceneRect.top + sceneRect.height * 0.64 - pad}px`;
  emberBtn.style.width = `${sceneRect.width * 0.48 + pad * 2}px`;
  emberBtn.style.height = `${sceneRect.height * 0.20 + pad * 2}px`;
}

syncEmitterPosition();
smoke.seedRoomAir();

window.addEventListener('resize', () => {
  smoke.resize();
  syncEmitterPosition();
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
  if (!smoke.isLit) return;

  if (typeof navigator.vibrate === 'function') {
    navigator.vibrate(18);
  }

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

  stage.classList.remove('is-extinguished');
  emberBtn.classList.remove('is-off');
  emberBtn.removeAttribute('aria-disabled');

  syncEmitterPosition();
  smoke.reignite();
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
  smoke.step(dt);
  smoke.render();

  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
