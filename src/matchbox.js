// ============================================================================
// Humo Premium® — Caja de cerillas 3D interactiva
// - Estética editorial minimalista (cartulina negra mate + detalles oro cepillado)
// - Estados: 'hidden' -> 'closed' -> 'open' (bandeja deslizable) -> 'striker' (giro 3D mostrando la lija) -> 'dismissed'
// - Textura procedural realista para la lija de fósforo rojo y las cerillas frescas
//   usando la veta real de matchstick-cold.jpg
// ============================================================================

const MATCH_SLOTS = 10;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Genera una textura fotorrealista de lija abrasiva de fósforo rojo/burdeos
 * con grano mineral, trama sutil y marcas leves de uso.
 */
function paintStrikerTexture(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const rand = seededRand(847291);

  // Base cartón kraft oscuro en los bordes superior e inferior
  ctx.fillStyle = '#1e1916';
  ctx.fillRect(0, 0, w, h);

  // Franja principal de lija de fósforo (ligeramente retraída para dejar el marco de cartón)
  const padX = Math.round(w * 0.025);
  const padY = Math.round(h * 0.13);
  const sw = w - padX * 2;
  const sh = h - padY * 2;

  const baseGrad = ctx.createLinearGradient(0, padY, 0, padY + sh);
  baseGrad.addColorStop(0, '#783226');
  baseGrad.addColorStop(0.24, '#923f2f');
  baseGrad.addColorStop(0.55, '#7e3427');
  baseGrad.addColorStop(0.85, '#62261d');
  baseGrad.addColorStop(1, '#441913');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(padX, padY, sw, sh);

  ctx.save();
  ctx.beginPath();
  ctx.rect(padX, padY, sw, sh);
  ctx.clip();

  // Micro-trama diagonal clásica de lija de seguridad (muy sutil)
  ctx.strokeStyle = 'rgba(28, 9, 7, 0.24)';
  ctx.lineWidth = 1;
  const step = 9;
  for (let x = padX - sh; x < padX + sw + sh; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, padY);
    ctx.lineTo(x + sh, padY + sh);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x + sh, padY);
    ctx.lineTo(x, padY + sh);
    ctx.stroke();
  }

  // Miles de gránulos abrasivos minerales (fósforo rojo + vidrio molido)
  const grainCount = 3400;
  for (let i = 0; i < grainCount; i++) {
    const gx = padX + rand() * sw;
    const gy = padY + rand() * sh;
    const r = 0.55 + rand() * 1.45;
    const tone = rand();
    if (tone < 0.42) {
      ctx.fillStyle = `rgba(34, 11, 8, ${(0.22 + rand() * 0.36).toFixed(3)})`;
    } else if (tone < 0.80) {
      ctx.fillStyle = `rgba(176, 78, 56, ${(0.20 + rand() * 0.34).toFixed(3)})`;
    } else if (tone < 0.95) {
      ctx.fillStyle = `rgba(224, 134, 96, ${(0.16 + rand() * 0.24).toFixed(3)})`;
    } else {
      // Destello mineral minúsculo (polvo de vidrio abrasivo)
      ctx.fillStyle = `rgba(255, 224, 196, ${(0.20 + rand() * 0.24).toFixed(3)})`;
    }
    ctx.fillRect(gx, gy, r, r);
  }

  // Dos o tres finas estrías sutiles de raspado artesanal
  for (let s = 0; s < 3; s++) {
    const y0 = padY + sh * (0.24 + rand() * 0.52);
    const x0 = padX + sw * (0.1 + rand() * 0.35);
    const len = sw * (0.24 + rand() * 0.32);
    ctx.strokeStyle = `rgba(22, 8, 7, ${(0.16 + rand() * 0.14).toFixed(3)})`;
    ctx.lineWidth = 1.2 + rand() * 1.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + len, y0 + (rand() - 0.5) * 6);
    ctx.stroke();
  }

  // Iluminación de estudio cenital muy sutil
  const sheen = ctx.createLinearGradient(padX, padY, padX + sw, padY + sh);
  sheen.addColorStop(0, 'rgba(255, 215, 185, 0.08)');
  sheen.addColorStop(0.5, 'rgba(255, 215, 185, 0.02)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
  ctx.fillStyle = sheen;
  ctx.fillRect(padX, padY, sw, sh);

  // Sombra interior fina en el reborde de la lija
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX + 0.5, padY + 0.5, sw - 1, sh - 1);

  ctx.restore();

  // Filete dorado ultra-sutil junto al borde de la funda
  ctx.fillStyle = 'rgba(198, 168, 107, 0.22)';
  ctx.fillRect(0, 0, w, 1.5);
  ctx.fillRect(0, h - 1.5, w, 1.5);
}

/**
 * Dibuja las cerillas frescas dentro de la bandeja interior usando la veta real
 * de matchstick-cold.jpg y cabezas de fósforo rojo carmesí.
 */
function paintTrayMatches(canvas, woodImg, matches, hoveredIdx = -1) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Fondo interior de la bandeja (cartón negro-kraft profundo)
  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0, '#09090b');
  bg.addColorStop(0.45, '#131214');
  bg.addColorStop(1, '#181617');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const marginY = h * 0.105;
  const usableH = h - marginY * 2;
  const slotH = usableH / MATCH_SLOTS;

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (m.taken) continue;

    const isHover = i === hoveredIdx;
    const cy = marginY + (i + 0.5) * slotH + m.offsetY;
    const stickH = slotH * 0.56;
    const shiftX = m.offsetX + (isHover ? 16 : 0);
    const stickStartX = w * 0.08 + shiftX;
    const stickEndX = w * 0.81 + shiftX;
    const stickLen = stickEndX - stickStartX;

    ctx.save();
    ctx.translate(stickStartX + stickLen * 0.5, cy);
    ctx.rotate(m.angle + (isHover ? -0.012 : 0));

    // Sombra suave bajo cada palito
    ctx.fillStyle = isHover ? 'rgba(0, 0, 0, 0.62)' : 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(-stickLen * 0.5, -stickH * 0.35 + (isHover ? 4 : 2.5), stickLen + 18, stickH * 0.95);

    // Palito de madera con textura real (si la imagen ya cargó) o degradado fiel
    if (woodImg) {
      ctx.drawImage(
        woodImg,
        120 + m.grainShift,
        558,
        220,
        40,
        -stickLen * 0.5,
        -stickH * 0.5,
        stickLen,
        stickH
      );
      // Sombrear el extremo izquierdo que se hunde dentro de la funda
      const woodShade = ctx.createLinearGradient(-stickLen * 0.5, 0, stickLen * 0.5, 0);
      woodShade.addColorStop(0, 'rgba(0, 0, 0, 0.46)');
      woodShade.addColorStop(0.32, 'rgba(0, 0, 0, 0.08)');
      woodShade.addColorStop(0.85, isHover ? 'rgba(255, 240, 215, 0.14)' : 'rgba(255, 240, 215, 0.03)');
      woodShade.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
      ctx.fillStyle = woodShade;
      ctx.fillRect(-stickLen * 0.5, -stickH * 0.5, stickLen, stickH);
    } else {
      const wg = ctx.createLinearGradient(0, -stickH * 0.5, 0, stickH * 0.5);
      wg.addColorStop(0, '#d8c2a0');
      wg.addColorStop(0.6, '#b7976e');
      wg.addColorStop(1, '#7c6142');
      ctx.fillStyle = wg;
      ctx.fillRect(-stickLen * 0.5, -stickH * 0.5, stickLen, stickH);
    }

    // Cabeza de fósforo rojo carmesí mate en el extremo derecho
    const hx = stickLen * 0.5 + 8;
    const rx = stickH * 1.18;
    const ry = stickH * 0.72;
    const hg = ctx.createRadialGradient(hx - rx * 0.2, -ry * 0.28, ry * 0.1, hx, 0, rx * 1.1);
    hg.addColorStop(0, isHover ? '#d44836' : '#ba3829');
    hg.addColorStop(0.38, isHover ? '#a8261c' : '#942018');
    hg.addColorStop(0.76, '#65120e');
    hg.addColorStop(1, '#300605');

    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.ellipse(hx, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brillo cálido tenue en la cabeza resaltada
    if (isHover) {
      ctx.strokeStyle = 'rgba(235, 198, 134, 0.42)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(hx, 0, rx + 0.5, ry + 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  // Sombra interior de los bordes de la bandeja para dar profundidad física
  const innerTop = ctx.createLinearGradient(0, 0, 0, 18);
  innerTop.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
  innerTop.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = innerTop;
  ctx.fillRect(0, 0, w, 18);

  const innerBot = ctx.createLinearGradient(0, h - 18, 0, h);
  innerBot.addColorStop(0, 'rgba(0, 0, 0, 0)');
  innerBot.addColorStop(1, 'rgba(0, 0, 0, 0.72)');
  ctx.fillStyle = innerBot;
  ctx.fillRect(0, h - 18, w, 18);

  const innerLeft = ctx.createLinearGradient(0, 0, w * 0.34, 0);
  innerLeft.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  innerLeft.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = innerLeft;
  ctx.fillRect(0, 0, w * 0.34, h);
}

export class MatchboxController {
  constructor(rootEl, { onOpen, onPickMatch }) {
    this.root = rootEl;
    this.onOpen = onOpen;
    this.onPickMatch = onPickMatch;

    this.state = 'hidden'; // 'hidden' | 'closed' | 'open' | 'striker' | 'dismissed'
    this.woodImg = null;
    this.hoveredIdx = -1;
    this.strikerReadyAt = 0;
    this.scrapeResetTimer = null;

    this.matches = [];
    this.initMatches();
    this.buildDOM();
    this.bindEvents();
  }

  initMatches() {
    this.matches = [];
    for (let i = 0; i < MATCH_SLOTS; i++) {
      this.matches.push({
        taken: false,
        offsetX: (Math.random() - 0.5) * 14,
        offsetY: (Math.random() - 0.5) * 2.2,
        angle: (Math.random() - 0.5) * 0.036,
        grainShift: Math.random() * 48,
      });
    }
  }

  setWoodTexture(img) {
    this.woodImg = img;
    this.redrawTray();
  }

  buildDOM() {
    this.root.innerHTML = `
      <div class="matchbox-shadow" aria-hidden="true"></div>
      <div class="matchbox-rig">
        <div class="matchbox-box" id="matchbox-box" role="button" tabindex="0" aria-label="Abrir caja de cerillas Humo Premium">
          <!-- Bandeja interior deslizable con cerillas frescas -->
          <div class="matchbox-tray" id="matchbox-tray">
            <div class="matchbox-tray__bed">
              <canvas class="matchbox-tray__canvas" id="matchbox-tray-canvas" width="460" height="270"></canvas>
              <button
                type="button"
                class="matchbox-tray__hit"
                id="matchbox-tray-hit"
                aria-label="Coger una cerilla nueva"
              ></button>
            </div>
            <div class="matchbox-tray__wall matchbox-tray__wall--right"></div>
            <div class="matchbox-tray__wall matchbox-tray__wall--top"></div>
            <div class="matchbox-tray__wall matchbox-tray__wall--bottom"></div>
          </div>

          <!-- Funda exterior 3D -->
          <div class="matchbox-face matchbox-face--front">
            <div class="matchbox-label">
              <div class="matchbox-label__frame">
                <span class="matchbox-label__top">EDICIÓN RESERVA CORPORATIVA</span>
                <span class="matchbox-label__crest" aria-hidden="true">
                  <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
                    <path d="M14 3.5C14 8.5 18.8 11.4 18.8 16.4C18.8 19.3 16.7 21.6 14 21.6C11.3 21.6 9.2 19.3 9.2 16.4C9.2 13.8 10.9 11.7 12.2 10.1C12.3 11.8 13.1 12.7 13.8 12.8C13.2 9.8 14 6.8 14 3.5Z" stroke="currentColor" stroke-width="1.05" stroke-linejoin="round"/>
                    <line x1="6" y1="24.5" x2="22" y2="24.5" stroke="currentColor" stroke-width="0.9" opacity="0.65"/>
                  </svg>
                </span>
                <span class="matchbox-label__title">Humo Premium<sup>®</sup></span>
                <span class="matchbox-label__rule" aria-hidden="true"></span>
                <span class="matchbox-label__ref">REF. MK-360-PRO · DATA-FREE</span>
              </div>
            </div>
          </div>

          <div class="matchbox-face matchbox-face--back">
            <span class="matchbox-back__mark">HUMO PREMIUM® · MADRID</span>
          </div>

          <!-- Lija abrasiva en el canto largo inferior (se muestra al girar la caja) -->
          <div class="matchbox-face matchbox-face--striker" id="matchbox-striker">
            <canvas class="matchbox-striker__canvas" id="matchbox-striker-canvas" width="520" height="128"></canvas>
          </div>

          <div class="matchbox-face matchbox-face--top-edge"></div>
          <div class="matchbox-face matchbox-face--left-edge"></div>
        </div>
      </div>
    `;

    this.rigEl = this.root.querySelector('.matchbox-rig');
    this.boxEl = this.root.querySelector('#matchbox-box');
    this.trayEl = this.root.querySelector('#matchbox-tray');
    this.trayCanvas = this.root.querySelector('#matchbox-tray-canvas');
    this.trayHit = this.root.querySelector('#matchbox-tray-hit');
    this.strikerEl = this.root.querySelector('#matchbox-striker');
    this.strikerCanvas = this.root.querySelector('#matchbox-striker-canvas');

    paintStrikerTexture(this.strikerCanvas);
    this.redrawTray();
  }

  redrawTray() {
    if (!this.trayCanvas) return;
    paintTrayMatches(this.trayCanvas, this.woodImg, this.matches, this.hoveredIdx);
  }

  findMatchIndexAt(clientY) {
    const rect = this.trayHit.getBoundingClientRect();
    if (rect.height <= 0) return -1;
    const relY = clamp((clientY - rect.top) / rect.height, 0, 0.999);
    const ideal = Math.floor(relY * MATCH_SLOTS);
    // Buscar la cerilla disponible más cercana al puntero
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.matches.length; i++) {
      if (this.matches[i].taken) continue;
      const d = Math.abs(i - ideal);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  bindEvents() {
    // Clic / toque en la caja cerrada -> abrir bandeja
    this.boxEl.addEventListener('click', (e) => {
      if (this.state !== 'closed') return;
      e.stopPropagation();
      this.open();
      if (typeof this.onOpen === 'function') {
        this.onOpen();
      }
    });

    this.boxEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (this.state === 'closed') {
        e.preventDefault();
        this.open();
        if (typeof this.onOpen === 'function') {
          this.onOpen();
        }
      }
    });

    // Hover sobre las cerillas en la bandeja abierta
    this.trayHit.addEventListener('pointermove', (e) => {
      if (this.state !== 'open') return;
      const idx = this.findMatchIndexAt(e.clientY);
      if (idx !== this.hoveredIdx) {
        this.hoveredIdx = idx;
        this.redrawTray();
      }
    });

    this.trayHit.addEventListener('pointerleave', () => {
      if (this.hoveredIdx !== -1) {
        this.hoveredIdx = -1;
        this.redrawTray();
      }
    });

    // Agarrar una cerilla de la bandeja abierta (ratón o táctil)
    this.trayHit.addEventListener('pointerdown', (e) => {
      if (this.state !== 'open') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();

      const idx = this.findMatchIndexAt(e.clientY);
      if (idx !== -1) {
        this.matches[idx].taken = true;
      }
      this.hoveredIdx = -1;
      this.redrawTray();

      if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }

      this.showStriker();

      if (typeof this.onPickMatch === 'function') {
        this.onPickMatch({
          clientX: e.clientX,
          clientY: e.clientY,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
        });
      }
    });

    // Soporte de teclado accesible para coger una cerilla
    this.trayHit.addEventListener('keydown', (e) => {
      if (this.state !== 'open') return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();

      const rect = this.trayHit.getBoundingClientRect();
      const idx = this.matches.findIndex((m) => !m.taken);
      if (idx !== -1) this.matches[idx].taken = true;
      this.hoveredIdx = -1;
      this.redrawTray();
      this.showStriker();

      if (typeof this.onPickMatch === 'function') {
        this.onPickMatch({
          clientX: rect.left + rect.width * 0.55,
          clientY: rect.top + rect.height * 0.5,
          pointerId: null,
          pointerType: 'keyboard',
        });
      }
    });
  }

  setState(nextState) {
    this.state = nextState;
    this.root.dataset.state = nextState;
    this.root.setAttribute(
      'aria-hidden',
      nextState === 'hidden' || nextState === 'dismissed' ? 'true' : 'false'
    );

    if (nextState === 'closed') {
      this.boxEl.setAttribute('tabindex', '0');
      this.trayHit.setAttribute('tabindex', '-1');
    } else if (nextState === 'open') {
      this.boxEl.setAttribute('tabindex', '-1');
      this.trayHit.setAttribute('tabindex', '0');
    } else {
      this.boxEl.setAttribute('tabindex', '-1');
      this.trayHit.setAttribute('tabindex', '-1');
    }
  }

  showClosed() {
    this.initMatches();
    this.hoveredIdx = -1;
    this.redrawTray();
    this.setState('closed');
  }

  open() {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(12);
    }
    this.setState('open');
  }

  showStriker() {
    this.strikerReadyAt = performance.now() + 500;
    this.setState('striker');
  }

  dismiss() {
    this.setState('dismissed');
  }

  hide() {
    this.setState('hidden');
  }

  isStrikerReady() {
    return this.state === 'striker' && performance.now() >= this.strikerReadyAt;
  }

  getStrikerRect() {
    if (!this.strikerEl || this.state !== 'striker') return null;
    return this.strikerEl.getBoundingClientRect();
  }

  /**
   * Pequeño temblor táctil de la caja cuando la cabeza de la cerilla roza o raspa la lija.
   */
  pulseScrape(dirX = 1, intensity = 0.5) {
    if (!this.rigEl || this.state !== 'striker') return;
    const shift = clamp(dirX, -1, 1) * clamp(intensity, 0.2, 1.0) * 3.8;
    const rot = clamp(dirX, -1, 1) * clamp(intensity, 0.2, 1.0) * 0.9;
    this.rigEl.classList.add('is-scraping');
    this.rigEl.style.setProperty('--scrape-x', `${shift.toFixed(2)}px`);
    this.rigEl.style.setProperty('--scrape-rot', `${rot.toFixed(2)}deg`);
    clearTimeout(this.scrapeResetTimer);
    this.scrapeResetTimer = window.setTimeout(() => {
      if (this.rigEl) {
        this.rigEl.style.setProperty('--scrape-x', '0px');
        this.rigEl.style.setProperty('--scrape-rot', '0deg');
        window.setTimeout(() => {
          if (this.rigEl) this.rigEl.classList.remove('is-scraping');
        }, 70);
      }
    }, 65);
  }
}
