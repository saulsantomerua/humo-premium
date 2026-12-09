// ============================================================================
// Humo Premium® — Simulación física 2D de cuerpo rígido para la caída de la cerilla
// - Punto de aterrizaje aleatorio en el suelo (posición X, profundidad, escala y orientación)
// - Trayectorias aleatorias (caída cenital, diagonales y lanzamientos laterales)
// - Colisión multipunto contra el suelo con impulsos lineales, torque y fricción
// - Pre-simulación determinista (< 2 ms) con invariancia horizontal para garantizar
//   aterrizaje boca arriba y alineado al píxel con el emisor de humo
// ============================================================================

export const MATCH_IMG = {
  WIDTH: 1344,
  HEIGHT: 756,
  // Centro de masa ponderado (madera densa a la izquierda, cuello carbonizado ligero y cabeza porosa)
  COM_X: 387,
  COM_Y: 570.5,
  // Línea de apoyo sobre el suelo en reposo
  FLOOR_Y: 602,
  // Posición exacta de la cabeza incandescente (emisor de humo)
  TIP_X: 683.4,
  TIP_Y: 530.7,
  // Extremos horizontales del cuerpo real de la cerilla en la imagen
  STICK_LEFT_X: 110,
  STICK_RIGHT_X: 720,
};

export const MATCH_COM_U = MATCH_IMG.COM_X / MATCH_IMG.WIDTH;
export const MATCH_COM_V = MATCH_IMG.COM_Y / MATCH_IMG.HEIGHT;
export const MATCH_FLOOR_V = MATCH_IMG.FLOOR_Y / MATCH_IMG.HEIGHT;

// Polígono convexo de colisión en coordenadas relativas al centro de masa (píxeles de imagen)
const HULL_IMG_POINTS = [
  { x: 112 - MATCH_IMG.COM_X, y: 602 - MATCH_IMG.COM_Y }, // base izquierda madera
  { x: 115 - MATCH_IMG.COM_X, y: 555 - MATCH_IMG.COM_Y }, // borde superior izquierdo
  { x: 440 - MATCH_IMG.COM_X, y: 601 - MATCH_IMG.COM_Y }, // apoyo transición madera-carbón
  { x: 555 - MATCH_IMG.COM_X, y: 594 - MATCH_IMG.COM_Y }, // curva inferior cuello carbonizado
  { x: 685 - MATCH_IMG.COM_X, y: 568 - MATCH_IMG.COM_Y }, // base cabeza porosa
  { x: 718 - MATCH_IMG.COM_X, y: 536 - MATCH_IMG.COM_Y }, // extremo derecho cabeza
  { x: 680 - MATCH_IMG.COM_X, y: 512 - MATCH_IMG.COM_Y }, // cima cabeza
];

const TIP_REL_IMG = {
  x: MATCH_IMG.TIP_X - MATCH_IMG.COM_X,
  y: MATCH_IMG.TIP_Y - MATCH_IMG.COM_Y,
};

const TWO_PI = Math.PI * 2;
const SIM_DT = 1 / 240;

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function wrapAngle(a) {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

export function getMatchMetrics(flipped) {
  const comU = flipped ? 1 - MATCH_COM_U : MATCH_COM_U;
  const tipU = flipped
    ? 1 - MATCH_IMG.TIP_X / MATCH_IMG.WIDTH
    : MATCH_IMG.TIP_X / MATCH_IMG.WIDTH;
  const stickLeftU = flipped
    ? 1 - MATCH_IMG.STICK_RIGHT_X / MATCH_IMG.WIDTH
    : MATCH_IMG.STICK_LEFT_X / MATCH_IMG.WIDTH;
  const stickRightU = flipped
    ? 1 - MATCH_IMG.STICK_LEFT_X / MATCH_IMG.WIDTH
    : MATCH_IMG.STICK_RIGHT_X / MATCH_IMG.WIDTH;

  return { comU, tipU, stickLeftU, stickRightU };
}

/**
 * Elige un lugar y postura de aterrizaje aleatorios en el suelo:
 * - Posición horizontal repartida libremente por la pantalla (manteniendo márgenes para el humo)
 * - Profundidad variable sobre el plano del suelo (con escala sutil de perspectiva)
 * - Orientación aleatoria izquierda / derecha (cabeza incandescente a un lado u otro)
 * - Ligera inclinación orgánica en reposo (±3°)
 */
export function pickRandomLanding({ vw, vh }) {
  const flipped = Math.random() < 0.5;
  const depth = Math.random(); // 0 = primer plano cercano, 1 = algo más atrás en el suelo
  const depthScale = 1.06 - depth * 0.22; // 0.84 .. 1.06

  const baseWidth = vw <= 640 ? vw * 0.50 : Math.min(175, vw * 0.46);
  const boxWidth = baseWidth * depthScale;

  const { tipU, stickLeftU, stickRightU } = getMatchMetrics(flipped);

  // Límites seguros para que ni la cerilla ni el hilo de humo queden pegados al borde
  const edgePad = Math.max(20, vw * 0.05);
  const smokeMinX = vw * (vw <= 640 ? 0.18 : 0.14);
  const smokeMaxX = vw * (vw <= 640 ? 0.82 : 0.86);

  // centerX es el `left` CSS de .match-scene (que lleva translateX(-50%))
  // Por tanto boxLeft = centerX - 0.5 * boxWidth
  const minCenterByStick = edgePad + (0.5 - stickLeftU) * boxWidth;
  const maxCenterByStick = vw - edgePad + (0.5 - stickRightU) * boxWidth;
  const minCenterBySmoke = smokeMinX + (0.5 - tipU) * boxWidth;
  const maxCenterBySmoke = smokeMaxX + (0.5 - tipU) * boxWidth;

  const minCenter = Math.max(minCenterByStick, minCenterBySmoke);
  const maxCenter = Math.min(maxCenterByStick, maxCenterBySmoke);

  const centerX =
    minCenter < maxCenter
      ? randRange(minCenter, maxCenter)
      : (minCenter + maxCenter) * 0.5;

  const minBottom = 10;
  const maxBottom = Math.min(115, vh * 0.135);
  const bottomPx = minBottom + depth * (maxBottom - minBottom);

  return {
    flipped,
    depth,
    depthScale,
    leftFrac: centerX / vw,
    bottomFrac: bottomPx / vh,
    restAngle: randRange(-0.052, 0.052),
  };
}

function pickArchetype() {
  const r = Math.random();
  if (r < 0.26) return 'top';
  if (r < 0.48) return 'top-left';
  if (r < 0.70) return 'top-right';
  if (r < 0.85) return 'side-left';
  return 'side-right';
}

function computeBounds(x, y, theta, hull) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i];
    const wx = x + p.x * c - p.y * s;
    const wy = y + p.x * s + p.y * c;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  }
  return { minX, maxX, minY, maxY };
}

function isOutsideViewport(bounds, vw, vh, margin) {
  return (
    bounds.maxY < -margin ||
    bounds.maxX < -margin ||
    bounds.minX > vw + margin
  );
}

function simulateCandidate({
  vw,
  vh,
  restComX,
  restComY,
  floorY,
  pxScale,
  flipped,
  restAngle,
  archetype,
  forcedParams = null,
}) {
  const signX = flipped ? -1 : 1;
  const hull = HULL_IMG_POINTS.map((p) => ({
    x: p.x * signX * pxScale,
    y: p.y * pxScale,
  }));
  const tipRel = {
    x: TIP_REL_IMG.x * signX * pxScale,
    y: TIP_REL_IMG.y * pxScale,
  };

  const stickLength = 608 * pxScale;
  const restComOffset = (MATCH_IMG.FLOOR_Y - MATCH_IMG.COM_Y) * pxScale;
  // Momento de inercia de varilla esbelta (masa=1)
  const inertia = 0.072 * stickLength * stickLength;
  const gravity = clamp(vh * 2.55, 1650, 2900);

  let y0;
  let vx0;
  let vy0;
  let angle0;
  let omega0;
  let restitution;
  let friction;

  if (forcedParams) {
    ({ y0, vx0, vy0, angle0, omega0, restitution, friction } = forcedParams);
  } else {
    restitution = randRange(0.45, 0.57);
    friction = randRange(0.32, 0.50);

    // Escala horizontal coherente con el ancho disponible
    const horizUnit = clamp(vw, 360, 1440);

    if (archetype === 'top') {
      y0 = -stickLength * randRange(0.7, 1.2);
      vx0 = randRange(-0.18, 0.18) * horizUnit;
      vy0 = randRange(80, 280);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = (Math.random() < 0.5 ? -1 : 1) * randRange(1.8, 6.2);
    } else if (archetype === 'top-left') {
      y0 = -stickLength * randRange(0.6, 1.1);
      vx0 = randRange(0.24, 0.58) * horizUnit;
      vy0 = randRange(40, 240);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = randRange(2.2, 7.6) * (Math.random() < 0.78 ? 1 : -1);
    } else if (archetype === 'top-right') {
      y0 = -stickLength * randRange(0.6, 1.1);
      vx0 = -randRange(0.24, 0.58) * horizUnit;
      vy0 = randRange(40, 240);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = -randRange(2.2, 7.6) * (Math.random() < 0.78 ? 1 : -1);
    } else if (archetype === 'side-left') {
      // Lanzamiento lateral desde la izquierda con arco natural
      y0 = vh * randRange(0.14, 0.48);
      vx0 = randRange(0.44, 0.88) * horizUnit;
      vy0 = randRange(-260, 120);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = randRange(3.2, 8.8) * (Math.random() < 0.8 ? 1 : -1);
    } else {
      // Lanzamiento lateral desde la derecha
      y0 = vh * randRange(0.14, 0.48);
      vx0 = -randRange(0.44, 0.88) * horizUnit;
      vy0 = randRange(-260, 120);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = -randRange(3.2, 8.8) * (Math.random() < 0.8 ? 1 : -1);
    }
  }

  let x = 0;
  let y = y0;
  let vx = vx0;
  let vy = vy0;
  let theta = angle0;
  let omega = omega0;

  const rawFrames = [];
  const rawImpacts = [];
  let t = 0;
  let bounces = 0;
  let lastImpactTime = -1;
  let calmSteps = 0;
  let settled = false;

  const maxSteps = Math.floor(3.4 / SIM_DT);

  for (let step = 0; step < maxSteps; step++) {
    rawFrames.push({ t, x, y, theta });

    // Gravedad + ligera resistencia del aire (la cerilla pesa ~0.12 g)
    vy += gravity * SIM_DT;
    vx *= 1 - 0.16 * SIM_DT;
    vy *= 1 - 0.10 * SIM_DT;
    omega *= 1 - 0.24 * SIM_DT;

    x += vx * SIM_DT;
    y += vy * SIM_DT;
    theta += omega * SIM_DT;
    t += SIM_DT;

    // Detección y resolución de colisiones contra el suelo plano y = floorY
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    let maxPen = 0;
    const contacts = [];
    for (let i = 0; i < hull.length; i++) {
      const p = hull[i];
      const rx = p.x * c - p.y * s;
      const ry = p.x * s + p.y * c;
      const py = y + ry;
      if (py > floorY) {
        const pen = py - floorY;
        if (pen > maxPen) maxPen = pen;
        contacts.push({ rx, ry, pen });
      }
    }

    if (contacts.length > 0) {
      // Corrección posicional inmediata para evitar hundimiento en la pizarra
      y -= maxPen;
      contacts.sort((a, b) => b.pen - a.pen);

      let strongestImpactV = 0;
      let strongestImpactX = x;

      // 2 pasadas sobre los puntos de contacto para estabilidad en apoyos dobles
      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < contacts.length; k++) {
          const { rx, ry } = contacts[k];
          const vpx = vx - omega * ry;
          const vpy = vy + omega * rx;

          if (vpy <= 0) continue;

          if (pass === 0 && vpy > strongestImpactV) {
            strongestImpactV = vpy;
            strongestImpactX = x + rx;
          }

          // Restitución suave dependiente de la velocidad de impacto (elimina micro-vibración infinita)
          let e = 0;
          if (vpy > 60) {
            const ramp = clamp((vpy - 60) / 110, 0, 1);
            e = restitution * ramp;
          }

          const invMassN = 1 + (rx * rx) / inertia;
          const jn = ((1 + e) * vpy) / invMassN;

          vy -= jn;
          omega -= (rx * jn) / inertia;

          // Fricción tangencial de Coulomb (deslizamiento realista con frenado)
          const vpxAfter = vx - omega * ry;
          const invMassT = 1 + (ry * ry) / inertia;
          const jt = clamp(-vpxAfter / invMassT, -friction * jn, friction * jn);

          vx += jt;
          omega -= (ry * jt) / inertia;
        }
      }

      // Fricción de arrastre y amortiguación de cabeceo cuando apoya sobre el suelo
      if (contacts.length >= 2) {
        omega *= 0.90;
        vx *= 0.96;
      }

      if (strongestImpactV > 85 && t - lastImpactTime > 0.045) {
        bounces += 1;
        lastImpactTime = t;
        rawImpacts.push({
          t,
          x: strongestImpactX,
          intensity: clamp(strongestImpactV / 950, 0.12, 1.0),
        });
      }
    }

    // Comprobar si la cerilla ya se ha detenido en el suelo
    const nearFloor = Math.abs(y - (floorY - restComOffset)) < 2.2;
    const lowSpeed =
      Math.abs(vx) < 7 && Math.abs(vy) < 10 && Math.abs(omega) < 0.22;

    if (bounces >= 1 && nearFloor && lowSpeed) {
      calmSteps += 1;
      if (calmSteps >= 12) {
        settled = true;
        break;
      }
    } else {
      calmSteps = 0;
    }
  }

  if (!settled && !forcedParams) {
    return null;
  }

  const finalFrame = rawFrames[rawFrames.length - 1];
  const wrappedFinal = wrapAngle(finalFrame.theta);

  // Debe aterrizar boca arriba (no volcada 180°) y haber rebotado al menos 2 veces
  if (!forcedParams) {
    if (Math.abs(wrappedFinal) > 0.14) return null;
    if (bounces < 2) return null;
  }

  // Invariancia horizontal exacta: desplazamos toda la trayectoria para aterrizar en restComX
  const shiftX = restComX - finalFrame.x;
  const targetAngle = finalFrame.theta - wrappedFinal + restAngle;

  let frames = rawFrames.map((f) => ({
    t: f.t,
    x: f.x + shiftX,
    y: f.y,
    theta: f.theta,
  }));
  let impacts = rawImpacts.map((imp) => ({
    t: imp.t,
    x: imp.x + shiftX,
    intensity: imp.intensity,
  }));

  // Asegurar que la cerilla entra limpiamente desde FUERA del viewport
  const edgeMargin = stickLength * 0.18;
  const firstBounds = computeBounds(frames[0].x, frames[0].y, frames[0].theta, hull);

  if (!isOutsideViewport(firstBounds, vw, vh, edgeMargin)) {
    // Retroceder balísticamente en caída libre hasta quedar fuera de pantalla
    let bx = frames[0].x;
    let by = frames[0].y;
    let bvx = vx0;
    let bvy = vy0;
    let btheta = frames[0].theta;
    let bomega = omega0;
    const prepend = [];
    let guard = 0;

    while (guard < 320) {
      guard += 1;
      bx -= bvx * SIM_DT;
      by -= bvy * SIM_DT;
      btheta -= bomega * SIM_DT;
      bvy -= gravity * SIM_DT;
      bvx /= 1 - 0.16 * SIM_DT;
      bvy /= 1 - 0.10 * SIM_DT;
      bomega /= 1 - 0.24 * SIM_DT;

      prepend.push({ x: bx, y: by, theta: btheta });
      const b = computeBounds(bx, by, btheta, hull);
      if (isOutsideViewport(b, vw, vh, edgeMargin)) {
        break;
      }
    }

    if (prepend.length > 0) {
      prepend.reverse();
      const addedTime = prepend.length * SIM_DT;
      const prefixed = prepend.map((p, idx) => ({
        t: idx * SIM_DT,
        x: p.x,
        y: p.y,
        theta: p.theta,
      }));
      frames = prefixed.concat(
        frames.map((f) => ({
          t: f.t + addedTime,
          x: f.x,
          y: f.y,
          theta: f.theta,
        }))
      );
      impacts = impacts.map((imp) => ({
        ...imp,
        t: imp.t + addedTime,
      }));
    }
  }

  // Recortar cualquier tiempo muerto excesivo mientras sigue completamente fuera de pantalla
  let entryIdx = 0;
  for (let i = 0; i < frames.length; i++) {
    const b = computeBounds(frames[i].x, frames[i].y, frames[i].theta, hull);
    if (!isOutsideViewport(b, vw, vh, edgeMargin * 0.5)) {
      entryIdx = Math.max(0, i - 3);
      break;
    }
  }

  if (entryIdx > 0) {
    const tOffset = frames[entryIdx].t;
    frames = frames.slice(entryIdx).map((f) => ({
      t: f.t - tOffset,
      x: f.x,
      y: f.y,
      theta: f.theta,
    }));
    impacts = impacts
      .filter((imp) => imp.t >= tOffset)
      .map((imp) => ({
        ...imp,
        t: imp.t - tOffset,
      }));
  }

  // Comprobar que una vez dentro de pantalla no se sale por los laterales en los rebotes
  if (!forcedParams) {
    const firstImpactT = impacts.length > 0 ? impacts[0].t : 0.4;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].t < firstImpactT) continue;
      const b = computeBounds(frames[i].x, frames[i].y, frames[i].theta, hull);
      if (b.minX < -stickLength * 0.25 || b.maxX > vw + stickLength * 0.25) {
        return null;
      }
    }
  }

  // Remate ultrasuave de 90 ms para asentar la micro-vibración final al ángulo de reposo
  const last = frames[frames.length - 1];
  const settleDuration = 0.09;
  const settleSteps = Math.round(settleDuration / SIM_DT);
  for (let i = 1; i <= settleSteps; i++) {
    const u = i / settleSteps;
    const ease = 1 - Math.pow(1 - u, 3);
    frames.push({
      t: last.t + i * SIM_DT,
      x: last.x + (restComX - last.x) * ease,
      y: last.y + (restComY - last.y) * ease,
      theta: last.theta + (targetAngle - last.theta) * ease,
    });
  }

  const duration = frames[frames.length - 1].t;
  if (!forcedParams && (duration < 0.95 || duration > 2.55)) {
    return null;
  }

  return {
    archetype,
    duration,
    frames,
    impacts,
    hull,
    tipRel,
    restComX,
    restComY,
    floorY,
    targetAngle,
  };
}

export class MatchDropSimulation {
  constructor({ vw, vh, restRect, flipped = false, restAngle = 0 }) {
    this.vw = vw;
    this.vh = vh;
    this.restRect = restRect;
    this.flipped = flipped;
    this.restAngle = restAngle;

    const { comU } = getMatchMetrics(flipped);
    const pxScale = restRect.width / MATCH_IMG.WIDTH;
    const restComX = restRect.left + restRect.width * comU;
    const restComY = restRect.top + restRect.height * MATCH_COM_V;
    const floorY = restRect.top + restRect.height * MATCH_FLOOR_V;

    let result = null;
    for (let attempt = 0; attempt < 56; attempt++) {
      const archetype = pickArchetype();
      result = simulateCandidate({
        vw,
        vh,
        restComX,
        restComY,
        floorY,
        pxScale,
        flipped,
        restAngle,
        archetype,
      });
      if (result) break;
    }

    // Respaldo garantizado si ningún intento aleatorio cumplió los criterios
    if (!result) {
      const side = restComX > vw * 0.5 ? 1 : -1;
      result = simulateCandidate({
        vw,
        vh,
        restComX,
        restComY,
        floorY,
        pxScale,
        flipped,
        restAngle,
        archetype: side > 0 ? 'top-left' : 'top-right',
        forcedParams: {
          y0: -90,
          vx0: side * clamp(vw * 0.24, 110, 280),
          vy0: 140,
          angle0: side * 0.55,
          omega0: side * 3.2,
          restitution: 0.48,
          friction: 0.42,
        },
      });
    }

    this.trajectory = result;
    this.duration = result.duration;
    this.archetype = result.archetype;
  }

  sample(elapsed) {
    const {
      frames,
      impacts,
      hull,
      tipRel,
      restComX,
      restComY,
      floorY,
      duration,
    } = this.trajectory;

    const t = clamp(elapsed, 0, duration);
    const settled = elapsed >= duration;

    const fIdx = clamp(t / SIM_DT, 0, frames.length - 1);
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(frames.length - 1, i0 + 1);
    const frac = fIdx - i0;

    const a = frames[i0];
    const b = frames[i1];
    const x = a.x + (b.x - a.x) * frac;
    const y = a.y + (b.y - a.y) * frac;
    const angle = a.theta + (b.theta - a.theta) * frac;

    const bounds = computeBounds(x, y, angle, hull);
    const height = Math.max(0, floorY - bounds.maxY);
    const spanWidth = Math.max(16, bounds.maxX - bounds.minX);
    const midX = (bounds.minX + bounds.maxX) * 0.5;

    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const tipX = x + tipRel.x * c - tipRel.y * s;
    const tipY = y + tipRel.x * s + tipRel.y * c;
    const tipHeight = Math.max(0, floorY - tipY);

    let impactFlash = 0;
    for (let i = 0; i < impacts.length; i++) {
      const dtImp = elapsed - impacts[i].t;
      if (dtImp >= 0 && dtImp < 0.34) {
        const pulse = Math.exp(-dtImp * 10.5) * impacts[i].intensity;
        if (pulse > impactFlash) impactFlash = pulse;
      }
    }

    return {
      dx: x - restComX,
      dy: y - restComY,
      angle,
      height,
      midX,
      spanWidth,
      tipX,
      tipHeight,
      impactFlash,
      settled,
    };
  }
}
