// ============================================================================
// Humo Premium® — Motor de llama viva, chispas de fricción y quemadura táctil
// - Llama orgánica multicapa (base azul de combustión + núcleo incandescente +
//   cuerpo dorado + halo cálido) con inclinación aerodinámica real según velocidad
// - Chispas con estela balística al rozar o raspar rápidamente la lija
// - Aviso térmico progresivo y destello de quemadura al sujetar la cerilla demasiado tiempo
// ============================================================================

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

/**
 * Traza una silueta orgánica de gota de llama desde el origen (0, 0) hacia arriba (-Y),
 * con inclinación lateral (bendX) y ligera ondulación en la punta (tipSway).
 */
function traceFlameDrop(ctx, width, height, bendX, tipSway) {
  const tipX = bendX + tipSway;
  const tipY = -height;
  const hw = width * 0.5;

  ctx.beginPath();
  ctx.moveTo(0, width * 0.18);
  ctx.bezierCurveTo(
    hw * 1.15,
    width * 0.06,
    hw * 1.05 + bendX * 0.32,
    -height * 0.44,
    tipX,
    tipY
  );
  ctx.bezierCurveTo(
    -hw * 1.05 + bendX * 0.32,
    -height * 0.44,
    -hw * 1.15,
    width * 0.06,
    0,
    width * 0.18
  );
  ctx.closePath();
}

export class MatchFlameFX {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 1;
    this.height = 1;

    this.time = Math.random() * 50;
    this.sparks = [];
    this.motes = [];
    this.ignitionFlare = 0;
    this.ignitionPos = { x: 0, y: 0 };
    this.burnFlash = 0;
    this.burnFlashPos = { x: 0, y: 0 };

    // Estado suavizado de la llama para inercia natural
    this.smoothBendX = 0;
    this.smoothStretch = 1;
    this.moteAccum = 0;

    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth || window.innerWidth));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight || window.innerHeight));
    if (this.width !== w || this.height !== h || this.dpr !== dpr) {
      this.dpr = dpr;
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
  }

  clear() {
    this.sparks.length = 0;
    this.motes.length = 0;
    this.ignitionFlare = 0;
    this.burnFlash = 0;
    this.smoothBendX = 0;
    this.smoothStretch = 1;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  spawnSparks(
    x,
    y,
    {
      count = 6,
      dirX = 0,
      dirY = -1,
      speedMin = 90,
      speedMax = 340,
      spread = 1.1,
      lifeMin = 0.16,
      lifeMax = 0.45,
      size = 1.5,
    } = {}
  ) {
    const baseAngle = Math.atan2(dirY, dirX);
    for (let i = 0; i < count; i++) {
      const a = baseAngle + (Math.random() - 0.5) * spread * 2;
      const spd = randRange(speedMin, speedMax);
      this.sparks.push({
        x: x + randRange(-2.5, 2.5),
        y: y + randRange(-2.5, 2.5),
        px: x,
        py: y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: randRange(lifeMin, lifeMax),
        size: size * randRange(0.7, 1.45),
      });
    }
  }

  triggerIgnition(x, y, dirX = 1) {
    this.ignitionFlare = 1.0;
    this.ignitionPos.x = x;
    this.ignitionPos.y = y;

    // Estallido principal de chispas incandescentes en dirección del raspado
    this.spawnSparks(x, y, {
      count: 20,
      dirX: dirX * 0.85,
      dirY: -0.55,
      speedMin: 130,
      speedMax: 460,
      spread: 0.95,
      lifeMin: 0.22,
      lifeMax: 0.58,
      size: 1.75,
    });

    // Algunas micro-chispas radiales
    this.spawnSparks(x, y, {
      count: 10,
      dirX: 0,
      dirY: -1,
      speedMin: 60,
      speedMax: 210,
      spread: Math.PI,
      lifeMin: 0.14,
      lifeMax: 0.36,
      size: 1.25,
    });
  }

  triggerFingerBurn(x, y) {
    this.burnFlash = 1.0;
    this.burnFlashPos.x = x;
    this.burnFlashPos.y = y;
    this.spawnSparks(x, y, {
      count: 6,
      dirX: 0,
      dirY: -1,
      speedMin: 40,
      speedMax: 130,
      spread: Math.PI,
      lifeMin: 0.12,
      lifeMax: 0.28,
      size: 1.1,
    });
  }

  stepParticles(dt) {
    const gravity = 640;

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.px = s.x;
      s.py = s.y;
      s.vy += gravity * dt;
      const drag = Math.exp(-3.4 * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      m.life += dt;
      if (m.life >= m.maxLife) {
        this.motes.splice(i, 1);
        continue;
      }
      m.vx += Math.sin(this.time * 5 + m.phase) * 28 * dt;
      m.vy -= 52 * dt; // flotabilidad suave hacia arriba
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }

    if (this.ignitionFlare > 0) {
      this.ignitionFlare = Math.max(0, this.ignitionFlare - dt * 2.4);
    }
    if (this.burnFlash > 0) {
      this.burnFlash = Math.max(0, this.burnFlash - dt * 2.1);
    }
  }

  drawFlame(ctx, flame, dt) {
    const {
      x,
      y,
      vx = 0,
      vy = 0,
      burnProgress = 0,
      maxBurn = 0.84,
      shakeStress = 0,
      onFloor = false,
    } = flame;

    const t = this.time;
    const remaining = clamp((maxBurn - burnProgress) / 0.16, 0, 1);
    // La llama mengua y chisporrotea suavemente en el último tramo antes de apagarse
    const dyingFlicker =
      remaining < 1
        ? 0.52 + 0.48 * Math.sin(t * 28 + Math.sin(t * 11)) * Math.max(0.25, remaining)
        : 1;
    const lifeScale = clamp(remaining, 0.08, 1) * dyingFlicker;

    // Resplandor inicial de azufre justo tras el raspado
    const flareBoost = this.ignitionFlare * this.ignitionFlare;

    // Oscilación orgánica multifrecuencia
    const n1 = Math.sin(t * 13.4) * 0.55 + Math.sin(t * 23.7 + 1.1) * 0.3 + Math.cos(t * 37.2) * 0.15;
    const n2 = Math.cos(t * 17.1 + 0.7) * 0.6 + Math.sin(t * 31.3 + 2.4) * 0.4;

    // Inclinación aerodinámica opuesta a la velocidad de la punta
    const targetBendX = clamp(-vx * 0.036, -34, 34);
    const speed = Math.hypot(vx, vy);
    const targetStretch = clamp(1 + speed / 1500 + flareBoost * 0.35 - shakeStress * 0.28, 0.55, 1.52);

    const smoothRate = 1 - Math.exp(-dt * 24);
    this.smoothBendX += (targetBendX - this.smoothBendX) * smoothRate;
    this.smoothStretch += (targetStretch - this.smoothStretch) * smoothRate;

    // Estrés por agitación: la llama se estira, adelgaza y parpadea antes de extinguirse
    const stressJitter =
      shakeStress > 0.05
        ? Math.sin(t * 52) * shakeStress * 8.5
        : 0;
    const stressFade = clamp(1 - shakeStress * 0.45 * (0.5 + 0.5 * Math.sin(t * 46)), 0.25, 1);

    // Escala base de la llama (adaptada discretamente a la pantalla y a si está en el suelo)
    const baseUnit = clamp(Math.min(this.width, this.height) * 0.032, 16, 25);
    const floorMod = onFloor ? 0.88 : 1.0;
    const flameW = baseUnit * (0.78 + flareBoost * 0.55 + n2 * 0.06) * lifeScale * floorMod * (1 - shakeStress * 0.28);
    const flameH =
      baseUnit *
      (2.15 + flareBoost * 0.85 + n1 * 0.18) *
      this.smoothStretch *
      lifeScale *
      floorMod;

    const bendX = this.smoothBendX + stressJitter;
    const tipSway = n1 * (2.6 + shakeStress * 6.5);

    // Emitir micro-pavesas ascendentes muy discretas
    this.moteAccum += dt * (2.2 + flareBoost * 8);
    if (this.moteAccum >= 1 && lifeScale > 0.3) {
      this.moteAccum -= 1;
      if (Math.random() < 0.65) {
        this.motes.push({
          x: x + randRange(-flameW * 0.25, flameW * 0.25),
          y: y - flameH * randRange(0.25, 0.7),
          vx: randRange(-14, 14) - vx * 0.08,
          vy: randRange(-55, -22),
          life: 0,
          maxLife: randRange(0.35, 0.85),
          size: randRange(0.8, 1.8),
          phase: randRange(0, Math.PI * 2),
        });
      }
    }

    ctx.save();
    ctx.translate(x, y);

    // 1. Halo atmosférico cálido que ilumina la oscuridad y el palito
    ctx.globalCompositeOperation = 'lighter';
    const haloR = Math.max(36, flameH * (2.6 + flareBoost * 1.4));
    const haloGrad = ctx.createRadialGradient(
      bendX * 0.25,
      -flameH * 0.34,
      2,
      bendX * 0.25,
      -flameH * 0.34,
      haloR
    );
    const haloAlpha = (0.20 + flareBoost * 0.26 + n2 * 0.02) * stressFade * clamp(lifeScale, 0.2, 1);
    haloGrad.addColorStop(0, `rgba(255, 168, 72, ${(haloAlpha * 1.15).toFixed(3)})`);
    haloGrad.addColorStop(0.32, `rgba(242, 102, 26, ${(haloAlpha * 0.62).toFixed(3)})`);
    haloGrad.addColorStop(0.7, `rgba(170, 44, 8, ${(haloAlpha * 0.16).toFixed(3)})`);
    haloGrad.addColorStop(1, 'rgba(120, 20, 0, 0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(bendX * 0.25, -flameH * 0.34, haloR, 0, Math.PI * 2);
    ctx.fill();

    // 2. Destello inicial de azufre (flash breve al raspar la lija)
    if (flareBoost > 0.02) {
      const fr = baseUnit * (1.8 + flareBoost * 2.2);
      const fg = ctx.createRadialGradient(0, -flameH * 0.15, 0, 0, -flameH * 0.15, fr);
      fg.addColorStop(0, `rgba(255, 250, 224, ${(flareBoost * 0.88).toFixed(3)})`);
      fg.addColorStop(0.35, `rgba(255, 194, 88, ${(flareBoost * 0.56).toFixed(3)})`);
      fg.addColorStop(0.7, `rgba(230, 88, 22, ${(flareBoost * 0.22).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(200, 50, 10, 0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, -flameH * 0.15, fr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Envolvente exterior ámbar-naranja de la llama
    ctx.globalCompositeOperation = 'screen';
    const outerGrad = ctx.createLinearGradient(0, flameW * 0.2, bendX + tipSway, -flameH);
    outerGrad.addColorStop(0, `rgba(225, 86, 18, ${(0.88 * stressFade).toFixed(3)})`);
    outerGrad.addColorStop(0.42, `rgba(255, 146, 36, ${(0.95 * stressFade).toFixed(3)})`);
    outerGrad.addColorStop(0.78, `rgba(255, 188, 62, ${(0.72 * stressFade).toFixed(3)})`);
    outerGrad.addColorStop(1, 'rgba(240, 110, 20, 0)');
    ctx.fillStyle = outerGrad;
    traceFlameDrop(ctx, flameW * 1.16, flameH, bendX, tipSway);
    ctx.fill();

    // 4. Cuerpo intermedio dorado brillante
    ctx.globalCompositeOperation = 'lighter';
    const midGrad = ctx.createLinearGradient(0, 0, bendX * 0.72 + tipSway * 0.6, -flameH * 0.78);
    midGrad.addColorStop(0, `rgba(255, 168, 56, ${(0.72 * stressFade).toFixed(3)})`);
    midGrad.addColorStop(0.35, `rgba(255, 226, 128, ${(0.94 * stressFade).toFixed(3)})`);
    midGrad.addColorStop(0.75, `rgba(255, 198, 86, ${(0.58 * stressFade).toFixed(3)})`);
    midGrad.addColorStop(1, 'rgba(255, 140, 32, 0)');
    ctx.fillStyle = midGrad;
    traceFlameDrop(ctx, flameW * 0.72, flameH * 0.78, bendX * 0.72, tipSway * 0.58);
    ctx.fill();

    // 5. Núcleo blanco-marfil incandescente
    const coreGrad = ctx.createRadialGradient(
      bendX * 0.16,
      -flameH * 0.24,
      0,
      bendX * 0.2,
      -flameH * 0.28,
      flameH * 0.42
    );
    coreGrad.addColorStop(0, `rgba(255, 253, 238, ${(0.95 * stressFade).toFixed(3)})`);
    coreGrad.addColorStop(0.45, `rgba(255, 238, 178, ${(0.65 * stressFade).toFixed(3)})`);
    coreGrad.addColorStop(1, 'rgba(255, 185, 80, 0)');
    ctx.fillStyle = coreGrad;
    traceFlameDrop(ctx, flameW * 0.42, flameH * 0.52, bendX * 0.44, tipSway * 0.32);
    ctx.fill();

    // 6. Base azul-cian de combustión completa pegada a la madera/cabeza
    const blueR = flameW * 0.56;
    const blueGrad = ctx.createRadialGradient(0, flameW * 0.04, 0, 0, -flameW * 0.06, blueR);
    blueGrad.addColorStop(0, `rgba(98, 174, 255, ${(0.52 * stressFade).toFixed(3)})`);
    blueGrad.addColorStop(0.52, `rgba(66, 128, 245, ${(0.34 * stressFade).toFixed(3)})`);
    blueGrad.addColorStop(1, 'rgba(40, 90, 220, 0)');
    ctx.fillStyle = blueGrad;
    ctx.beginPath();
    ctx.ellipse(0, -flameW * 0.02, blueR * 0.92, blueR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  drawHeatWarning(ctx, heatWarning) {
    if (!heatWarning || heatWarning.level <= 0.01) return;
    const { x, y, level } = heatWarning;
    const pulse = 0.72 + 0.28 * Math.sin(this.time * 22);
    const alpha = clamp(level * 0.52 * pulse, 0, 0.65);
    const radius = lerp(18, 46, level);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(x, y, 2, x, y, radius);
    g.addColorStop(0, `rgba(255, 118, 46, ${(alpha * 0.9).toFixed(3)})`);
    g.addColorStop(0.48, `rgba(214, 48, 18, ${(alpha * 0.48).toFixed(3)})`);
    g.addColorStop(1, 'rgba(140, 18, 6, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawBurnFlash(ctx) {
    if (this.burnFlash <= 0.01) return;
    const f = this.burnFlash;
    const { x, y } = this.burnFlashPos;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Pulso cálido en el punto de sujeción (sensación de quemadura instantánea)
    const r = lerp(74, 24, f);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255, 198, 120, ${(f * 0.68).toFixed(3)})`);
    g.addColorStop(0.35, `rgba(245, 76, 26, ${(f * 0.52).toFixed(3)})`);
    g.addColorStop(1, 'rgba(180, 24, 8, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Viñeta térmica ultra-sutil en los bordes de la pantalla
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const maxR = Math.hypot(cx, cy);
    const vig = ctx.createRadialGradient(cx, cy, maxR * 0.48, cx, cy, maxR);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(218, 56, 18, ${(f * 0.22).toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.restore();
  }

  drawParticles(ctx) {
    if (this.sparks.length === 0 && this.motes.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';

    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const u = s.life / s.maxLife;
      const alpha = (1 - u) * (1 - u);
      const r = 255;
      const g = Math.round(lerp(236, 72, u));
      const b = Math.round(lerp(168, 16, clamp(u * 1.6, 0, 1)));

      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = s.size * (1 - u * 0.45);
      ctx.beginPath();
      ctx.moveTo(s.px, s.py);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();

      // Punto brillante en la cabeza de la chispa
      ctx.fillStyle = `rgba(255, 246, 214, ${(alpha * 0.9).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const u = m.life / m.maxLife;
      const alpha = Math.sin(u * Math.PI) * 0.7;
      ctx.fillStyle = `rgba(255, 168, 74, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  render({ dt = 0.016, flame = null, heatWarning = null } = {}) {
    this.time += dt;
    this.stepParticles(dt);

    const hasAnything =
      flame !== null ||
      this.sparks.length > 0 ||
      this.motes.length > 0 ||
      this.ignitionFlare > 0.005 ||
      this.burnFlash > 0.005 ||
      (heatWarning && heatWarning.level > 0.01);

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    if (!hasAnything) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (flame) {
      this.drawFlame(ctx, flame, dt);
    }
    if (heatWarning) {
      this.drawHeatWarning(ctx, heatWarning);
    }
    this.drawParticles(ctx);
    this.drawBurnFlash(ctx);
  }
}
