// ============================================================================
// Humo Premium® — Simulación física 2D de cuerpo rígido para la caída de la cerilla
// - Acepta la geometría procedural exacta de cada cerilla única (CoM, casco y punta)
// - Punto de aterrizaje aleatorio en el suelo (posición X, profundidad, escala y orientación)
// - Trayectorias aleatorias (caída cenital, diagonales y lanzamientos laterales)
// - Colisión multipunto contra el suelo con impulsos lineales, torque y fricción
// ============================================================================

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

export function getBaseSceneWidth(vw) {
  return vw <= 640 ? vw * 0.36 : Math.min(128, vw * 0.34);
}

export function getMatchMetrics(geometry, flipped) {
  const {
    width,
    height,
    comX,
    comY,
    floorY,
    tipX,
    tipY,
    stickLeftX,
    stickRightX,
    stickTopY,
    stickBotY,
  } = geometry;

  const comU = flipped ? 1 - comX / width : comX / width;
  const comV = comY / height;
  const tipU = flipped ? 1 - tipX / width : tipX / width;
  const tipV = tipY / height;
  const floorV = floorY / height;
  const stickLeftU = flipped ? 1 - stickRightX / width : stickLeftX / width;
  const stickRightU = flipped ? 1 - stickLeftX / width : stickRightX / width;
  const stickTopV = stickTopY / height;
  const stickBotV = stickBotY / height;

  return {
    comU,
    comV,
    tipU,
    tipV,
    floorV,
    stickLeftU,
    stickRightU,
    stickTopV,
    stickBotV,
  };
}

/**
 * Elige un lugar y postura de aterrizaje aleatorios en el suelo para esta cerilla:
 * - Posición horizontal repartida libremente por la pantalla (con márgenes para el humo)
 * - Profundidad variable sobre el plano del suelo (con escala sutil de perspectiva)
 * - Orientación aleatoria izquierda / derecha
 * - Ligera inclinación orgánica en reposo (±3°)
 */
export function pickRandomLanding({ vw, vh, geometry }) {
  const flipped = Math.random() < 0.5;
  const depth = Math.random(); // 0 = primer plano cercano, 1 = algo más atrás en el suelo
  const depthScale = 1.08 - depth * 0.24; // 0.84 .. 1.08

  const boxWidth = getBaseSceneWidth(vw) * depthScale;
  const { tipU, stickLeftU, stickRightU } = getMatchMetrics(geometry, flipped);

  const edgePad = Math.max(20, vw * 0.05);
  const smokeMinX = vw * (vw <= 640 ? 0.18 : 0.14);
  const smokeMaxX = vw * (vw <= 640 ? 0.82 : 0.86);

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
  geometry,
  flipped,
  restAngle,
  archetype,
  forcedParams = null,
}) {
  const signX = flipped ? -1 : 1;
  const hull = geometry.hullPoints.map((p) => ({
    x: p.x * signX * pxScale,
    y: p.y * pxScale,
  }));
  const tipRel = {
    x: (geometry.tipX - geometry.comX) * signX * pxScale,
    y: (geometry.tipY - geometry.comY) * pxScale,
  };

  const stickLength = Math.max(
    40,
    (geometry.stickRightX - geometry.stickLeftX) * pxScale
  );
  const restComOffset = (geometry.floorY - geometry.comY) * pxScale;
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
      y0 = vh * randRange(0.14, 0.48);
      vx0 = randRange(0.44, 0.88) * horizUnit;
      vy0 = randRange(-260, 120);
      angle0 = randRange(-Math.PI, Math.PI);
      omega0 = randRange(3.2, 8.8) * (Math.random() < 0.8 ? 1 : -1);
    } else {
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

    vy += gravity * SIM_DT;
    vx *= 1 - 0.16 * SIM_DT;
    vy *= 1 - 0.10 * SIM_DT;
    omega *= 1 - 0.24 * SIM_DT;

    x += vx * SIM_DT;
    y += vy * SIM_DT;
    theta += omega * SIM_DT;
    t += SIM_DT;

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
      y -= maxPen;
      contacts.sort((a, b) => b.pen - a.pen);

      let strongestImpactV = 0;
      let strongestImpactX = x;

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

          let e = 0;
          if (vpy > 60) {
            const ramp = clamp((vpy - 60) / 110, 0, 1);
            e = restitution * ramp;
          }

          const invMassN = 1 + (rx * rx) / inertia;
          const jn = ((1 + e) * vpy) / invMassN;

          vy -= jn;
          omega -= (rx * jn) / inertia;

          const vpxAfter = vx - omega * ry;
          const invMassT = 1 + (ry * ry) / inertia;
          const jt = clamp(-vpxAfter / invMassT, -friction * jn, friction * jn);

          vx += jt;
          omega -= (ry * jt) / inertia;
        }
      }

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

    const nearFloor = Math.abs(y - (floorY - restComOffset)) < 2.4;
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

  if (!forcedParams) {
    if (Math.abs(wrappedFinal) > 0.16) return null;
    if (bounces < 2) return null;
  }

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

  const edgeMargin = stickLength * 0.18;
  const firstBounds = computeBounds(frames[0].x, frames[0].y, frames[0].theta, hull);

  if (!isOutsideViewport(firstBounds, vw, vh, edgeMargin)) {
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
  constructor({ vw, vh, restRect, geometry, flipped = false, restAngle = 0 }) {
    this.vw = vw;
    this.vh = vh;
    this.restRect = restRect;
    this.geometry = geometry;
    this.flipped = flipped;
    this.restAngle = restAngle;

    const { comU, comV, floorV } = getMatchMetrics(geometry, flipped);
    const pxScale = restRect.width / geometry.width;
    const restComX = restRect.left + restRect.width * comU;
    const restComY = restRect.top + restRect.height * comV;
    const floorY = restRect.top + restRect.height * floorV;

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
        geometry,
        flipped,
        restAngle,
        archetype,
      });
      if (result) break;
    }

    if (!result) {
      const side = restComX > vw * 0.5 ? 1 : -1;
      result = simulateCandidate({
        vw,
        vh,
        restComX,
        restComY,
        floorY,
        pxScale,
        geometry,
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
    const vx = i1 > i0 ? (b.x - a.x) / SIM_DT : 0;
    const vy = i1 > i0 ? (b.y - a.y) / SIM_DT : 0;
    const omega = i1 > i0 ? (b.theta - a.theta) / SIM_DT : 0;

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
      x,
      y,
      dx: x - restComX,
      dy: y - restComY,
      angle,
      vx,
      vy,
      omega,
      height,
      midX,
      spanWidth,
      tipX,
      tipY,
      tipHeight,
      bounds,
      impactFlash,
      speed: Math.hypot(vx, vy),
      settled,
    };
  }
}

/**
 * Cuerpo rígido 2D interactivo en tiempo real para agarrar, mover,
 * lanzar y rebotar la cerilla con física consistente respecto a su caída inicial.
 */
export class MatchPhysicsBody {
  constructor({ vw, vh, restRect, geometry, flipped = false, restAngle = 0 }) {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.angle = restAngle;
    this.omega = 0;

    this.isGrabbed = false;
    this.settled = true;
    this.calmTime = 0;
    this.elapsed = 0;
    this.lastImpactTime = -1;
    this.impactFlash = 0;

    this.grabLocalX = 0;
    this.grabLocalY = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.prevTargetX = 0;
    this.prevTargetY = 0;
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.pointerIdleTime = 0;
    this.holdBaseAngle = restAngle;

    this.restitution = 0.46;
    this.friction = 0.40;

    this.configure({ vw, vh, restRect, geometry, flipped });
    this.x = this.restComX;
    this.y = this.restComY;
    this.angle = restAngle;
  }

  configure({ vw, vh, restRect, geometry, flipped }) {
    this.vw = vw;
    this.vh = vh;
    this.restRect = restRect;
    this.geometry = geometry;
    this.flipped = flipped;

    const { comU, comV, floorV, stickLeftU, stickRightU, stickTopV, stickBotV } =
      getMatchMetrics(geometry, flipped);
    const signX = flipped ? -1 : 1;
    this.pxScale = restRect.width / geometry.width;

    this.restComX = restRect.left + restRect.width * comU;
    this.restComY = restRect.top + restRect.height * comV;
    this.floorY = restRect.top + restRect.height * floorV;

    this.hull = geometry.hullPoints.map((p) => ({
      x: p.x * signX * this.pxScale,
      y: p.y * this.pxScale,
    }));
    this.tipRel = {
      x: (geometry.tipX - geometry.comX) * signX * this.pxScale,
      y: (geometry.tipY - geometry.comY) * this.pxScale,
    };
    const hx = geometry.headX !== undefined ? geometry.headX : geometry.tipX;
    const hy = geometry.headY !== undefined ? geometry.headY : geometry.tipY;
    this.headRel = {
      x: (hx - geometry.comX) * signX * this.pxScale,
      y: (hy - geometry.comY) * this.pxScale,
    };
    const bfx = geometry.burnFrontX !== undefined ? geometry.burnFrontX : geometry.tipX;
    const bfy = geometry.burnFrontY !== undefined ? geometry.burnFrontY : geometry.tipY;
    this.burnFrontRel = {
      x: (bfx - geometry.comX) * signX * this.pxScale,
      y: (bfy - geometry.comY) * this.pxScale,
    };

    this.localMinX = (stickLeftU - comU) * restRect.width;
    this.localMaxX = (stickRightU - comU) * restRect.width;
    this.localMinY = (stickTopV - comV) * restRect.height;
    this.localMaxY = (stickBotV - comV) * restRect.height;

    this.stickLength = Math.max(
      40,
      (geometry.stickRightX - geometry.stickLeftX) * this.pxScale
    );
    this.inertia = 0.072 * this.stickLength * this.stickLength;
    this.gravity = clamp(vh * 2.55, 1650, 2900);
  }

  syncFromPose({ x, y, angle, vx = 0, vy = 0, omega = 0, settled = false }) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.vx = vx;
    this.vy = vy;
    this.omega = omega;
    this.settled = settled;
    this.calmTime = 0;
  }

  updateViewport({ vw, vh, restRect }) {
    const prevVw = this.vw || vw;
    const prevFloorY = this.floorY;
    const relXFrac = prevVw > 0 ? this.x / prevVw : 0.5;
    const heightAboveFloor = Math.max(0, prevFloorY - this.y);

    this.configure({
      vw,
      vh,
      restRect,
      geometry: this.geometry,
      flipped: this.flipped,
    });

    this.x = clamp(relXFrac * vw, 24, vw - 24);
    this.y = clamp(this.floorY - heightAboveFloor, 24, this.floorY);

    // Asegurar que ningún punto del casco quede enterrado bajo el nuevo suelo
    const bounds = computeBounds(this.x, this.y, this.angle, this.hull);
    if (bounds.maxY > this.floorY) {
      this.y -= bounds.maxY - this.floorY;
    }
  }

  updateGeometry(geometry) {
    if (!geometry || !this.restRect) return;
    this.configure({
      vw: this.vw,
      vh: this.vh,
      restRect: this.restRect,
      geometry,
      flipped: this.flipped,
    });
  }

  beginGrab(pointerX, pointerY, opts = null) {
    if (opts && typeof opts.grabLocalFrac === 'number') {
      const lx = this.localMinX + (this.localMaxX - this.localMinX) * clamp(opts.grabLocalFrac, 0.05, 0.95);
      const ly = (this.localMinY + this.localMaxY) * 0.5;
      this.grabLocalX = lx;
      this.grabLocalY = ly;
      if (typeof opts.holdAngle === 'number') {
        this.angle = opts.holdAngle;
      }
      // Colocar la cerilla inmediatamente con el punto de pellizco bajo el puntero
      const c = Math.cos(this.angle);
      const s = Math.sin(this.angle);
      const rx = lx * c - ly * s;
      const ry = lx * s + ly * c;
      this.x = clamp(pointerX - rx, 16, this.vw - 16);
      this.y = clamp(pointerY - ry, 16, this.floorY);
      this.vx = 0;
      this.vy = 0;
      this.omega = 0;
    } else {
      const c = Math.cos(-this.angle);
      const s = Math.sin(-this.angle);
      const relX = pointerX - this.x;
      const relY = pointerY - this.y;
      const lx = relX * c - relY * s;
      const ly = relX * s + relY * c;

      this.grabLocalX = clamp(lx, this.localMinX, this.localMaxX);
      this.grabLocalY = clamp(ly, this.localMinY, this.localMaxY);
    }

    const tx = clamp(pointerX, 10, this.vw - 10);
    const ty = clamp(pointerY, 10, this.vh - 6);
    this.targetX = tx;
    this.targetY = ty;
    this.prevTargetX = tx;
    this.prevTargetY = ty;
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.pointerIdleTime = 0;

    // Mantener la orientación actual con sujeción orgánica de dedos
    this.holdBaseAngle = opts && typeof opts.holdAngle === 'number' ? opts.holdAngle : this.angle;
    this.isGrabbed = true;
    this.settled = false;
    this.calmTime = 0;
  }

  updateGrabTarget(pointerX, pointerY, dt) {
    const tx = clamp(pointerX, 10, this.vw - 10);
    const ty = clamp(pointerY, 10, this.vh - 6);

    if (dt > 0.0005) {
      const instVx = (tx - this.prevTargetX) / dt;
      const instVy = (ty - this.prevTargetY) / dt;
      const alpha = 1 - Math.exp(-dt / 0.032);
      this.pointerVx += (instVx - this.pointerVx) * alpha;
      this.pointerVy += (instVy - this.pointerVy) * alpha;
    }

    this.prevTargetX = tx;
    this.prevTargetY = ty;
    this.targetX = tx;
    this.targetY = ty;
    this.pointerIdleTime = 0;
  }

  endGrab() {
    if (!this.isGrabbed) return;
    this.isGrabbed = false;
    this.settled = false;
    this.calmTime = 0;

    // Si el usuario mantuvo la cerilla quieta antes de soltar, dejarla caer limpia sin impulso residual
    const idleFade = Math.exp(-this.pointerIdleTime * 18);
    const pVx = this.pointerVx * idleFade;
    const pVy = this.pointerVy * idleFade;

    const maxSpeed = 2200;
    let releaseVx = this.vx * 0.32 + pVx * 0.68;
    let releaseVy = this.vy * 0.32 + pVy * 0.68;
    const spd = Math.hypot(releaseVx, releaseVy);
    if (spd > maxSpeed) {
      const scale = maxSpeed / spd;
      releaseVx *= scale;
      releaseVy *= scale;
    }

    this.vx = releaseVx;
    this.vy = releaseVy;
    this.omega = clamp(this.omega, -15, 15);
  }

  step(dt) {
    if (dt <= 0) return;

    this.elapsed += dt;
    this.impactFlash *= Math.exp(-10.5 * dt);
    if (this.impactFlash < 0.002) this.impactFlash = 0;

    if (this.isGrabbed) {
      this.pointerIdleTime += dt;
      if (this.pointerIdleTime > 0.025) {
        const decay = Math.exp(-dt / 0.04);
        this.pointerVx *= decay;
        this.pointerVy *= decay;
      }
    }

    if (!this.isGrabbed && this.settled) {
      return;
    }

    const subSteps = clamp(Math.ceil(dt / SIM_DT), 1, 10);
    const subDt = dt / subSteps;

    for (let step = 0; step < subSteps; step++) {
      if (this.isGrabbed) {
        this.stepGrabbed(subDt);
      } else {
        this.stepFreefall(subDt);
        if (this.settled) break;
      }
    }
  }

  stepGrabbed(subDt) {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const rx = this.grabLocalX * c - this.grabLocalY * s;
    const ry = this.grabLocalX * s + this.grabLocalY * c;

    const gx = this.x + rx;
    const gy = this.y + ry;
    const vgx = this.vx - this.omega * ry;
    const vgy = this.vy + this.omega * rx;

    // Resorte rígido-amortiguado que une el punto pellizcado al puntero/dedo
    const kPos = 2200;
    const cPos = 88;
    const fx = (this.targetX - gx) * kPos - vgx * cPos;
    const fy = (this.targetY - gy) * kPos - vgy * cPos;

    // Ligera gravedad para que el extremo libre ceda con peso real al agarrarla por un lado
    this.vx += fx * subDt;
    this.vy += (fy + this.gravity * 0.22) * subDt;

    // Torque por inercia del pellizco + rigidez elástica de la sujeción con los dedos
    const tauPinch = (rx * fy - ry * fx) / this.inertia;
    const angleErr = wrapAngle(this.holdBaseAngle - this.angle);
    const tauGrip = angleErr * 34 - this.omega * 9.5;
    this.omega += (tauPinch * 0.36 + tauGrip) * subDt;

    this.vx *= 1 - 0.8 * subDt;
    this.vy *= 1 - 0.8 * subDt;
    this.omega = clamp(this.omega, -18, 18);

    this.x += this.vx * subDt;
    this.y += this.vy * subDt;
    this.angle += this.omega * subDt;

    // Contacto suave con el suelo: si se empuja contra la pizarra, apoya y desliza
    const c2 = Math.cos(this.angle);
    const s2 = Math.sin(this.angle);
    let maxPen = 0;
    let deepestRx = 0;
    for (let i = 0; i < this.hull.length; i++) {
      const p = this.hull[i];
      const crx = p.x * c2 - p.y * s2;
      const cry = p.x * s2 + p.y * c2;
      const py = this.y + cry;
      if (py > this.floorY) {
        const pen = py - this.floorY;
        if (pen > maxPen) {
          maxPen = pen;
          deepestRx = crx;
        }
      }
    }

    if (maxPen > 0) {
      this.y -= maxPen;
      if (this.vy > 0) this.vy *= 0.2;
      this.omega -= ((deepestRx * maxPen * 160) / this.inertia) * subDt;
      this.holdBaseAngle += (this.angle - this.holdBaseAngle) * Math.min(1, subDt * 6);
    }

    // Mantener el centro de masa dentro de la ventana
    const pad = 16;
    if (this.x < pad) {
      this.x = pad;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > this.vw - pad) {
      this.x = this.vw - pad;
      if (this.vx > 0) this.vx = 0;
    }
    if (this.y < pad) {
      this.y = pad;
      if (this.vy < 0) this.vy = 0;
    }
  }

  stepFreefall(subDt) {
    this.vy += this.gravity * subDt;
    this.vx *= 1 - 0.16 * subDt;
    this.vy *= 1 - 0.10 * subDt;
    this.omega *= 1 - 0.24 * subDt;

    this.x += this.vx * subDt;
    this.y += this.vy * subDt;
    this.angle += this.omega * subDt;

    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);

    // 1. Colisión con paredes laterales y techo para no perder nunca la cerilla fuera de pantalla
    const wallPad = 8;
    const topPad = 6;
    const wallRestitution = 0.42;

    let minXPen = 0;
    let maxXPen = 0;
    let topPen = 0;
    let leftContactRy = 0;
    let rightContactRy = 0;
    let topContactRx = 0;

    let maxFloorPen = 0;
    const floorContacts = [];

    for (let i = 0; i < this.hull.length; i++) {
      const p = this.hull[i];
      const rx = p.x * c - p.y * s;
      const ry = p.x * s + p.y * c;
      const px = this.x + rx;
      const py = this.y + ry;

      if (px < wallPad) {
        const pen = wallPad - px;
        if (pen > minXPen) {
          minXPen = pen;
          leftContactRy = ry;
        }
      } else if (px > this.vw - wallPad) {
        const pen = px - (this.vw - wallPad);
        if (pen > maxXPen) {
          maxXPen = pen;
          rightContactRy = ry;
        }
      }

      if (py < topPad) {
        const pen = topPad - py;
        if (pen > topPen) {
          topPen = pen;
          topContactRx = rx;
        }
      }

      if (py > this.floorY) {
        const pen = py - this.floorY;
        if (pen > maxFloorPen) maxFloorPen = pen;
        floorContacts.push({ rx, ry, pen });
      }
    }

    if (minXPen > 0) {
      this.x += minXPen;
      const vpx = this.vx - this.omega * leftContactRy;
      if (vpx < 0) {
        const invMass = 1 + (leftContactRy * leftContactRy) / this.inertia;
        const j = (-(1 + wallRestitution) * vpx) / invMass;
        this.vx += j;
        this.omega -= (leftContactRy * j) / this.inertia;
      }
    } else if (maxXPen > 0) {
      this.x -= maxXPen;
      const vpx = this.vx - this.omega * rightContactRy;
      if (vpx > 0) {
        const invMass = 1 + (rightContactRy * rightContactRy) / this.inertia;
        const j = ((1 + wallRestitution) * vpx) / invMass;
        this.vx -= j;
        this.omega += (rightContactRy * j) / this.inertia;
      }
    }

    if (topPen > 0) {
      this.y += topPen;
      const vpy = this.vy + this.omega * topContactRx;
      if (vpy < 0) {
        const invMass = 1 + (topContactRx * topContactRx) / this.inertia;
        const j = (-(1 + wallRestitution) * vpy) / invMass;
        this.vy += j;
        this.omega += (topContactRx * j) / this.inertia;
      }
    }

    // 2. Colisión multipunto contra el plano del suelo con impulsos, torque y fricción
    if (floorContacts.length > 0) {
      this.y -= maxFloorPen;
      floorContacts.sort((a, b) => b.pen - a.pen);

      let strongestImpactV = 0;

      for (let pass = 0; pass < 2; pass++) {
        for (let k = 0; k < floorContacts.length; k++) {
          const { rx, ry } = floorContacts[k];
          const vpx = this.vx - this.omega * ry;
          const vpy = this.vy + this.omega * rx;

          if (vpy <= 0) continue;

          if (pass === 0 && vpy > strongestImpactV) {
            strongestImpactV = vpy;
          }

          let e = 0;
          if (vpy > 60) {
            const ramp = clamp((vpy - 60) / 110, 0, 1);
            e = this.restitution * ramp;
          }

          const invMassN = 1 + (rx * rx) / this.inertia;
          const jn = ((1 + e) * vpy) / invMassN;

          this.vy -= jn;
          this.omega -= (rx * jn) / this.inertia;

          const vpxAfter = this.vx - this.omega * ry;
          const invMassT = 1 + (ry * ry) / this.inertia;
          const jt = clamp(
            -vpxAfter / invMassT,
            -this.friction * jn,
            this.friction * jn
          );

          this.vx += jt;
          this.omega -= (ry * jt) / this.inertia;
        }
      }

      if (floorContacts.length >= 2) {
        this.omega *= 0.90;
        this.vx *= 0.95;
      }

      if (strongestImpactV > 80 && this.elapsed - this.lastImpactTime > 0.045) {
        this.lastImpactTime = this.elapsed;
        const intensity = clamp(strongestImpactV / 950, 0.14, 1.0);
        if (intensity > this.impactFlash) {
          this.impactFlash = intensity;
        }
      }
    }

    // 3. Detección de reposo estable sobre el suelo
    const bounds = computeBounds(this.x, this.y, this.angle, this.hull);
    const height = Math.max(0, this.floorY - bounds.maxY);
    const lowSpeed =
      Math.abs(this.vx) < 7 && Math.abs(this.vy) < 10 && Math.abs(this.omega) < 0.22;

    if (height < 2.2 && lowSpeed) {
      this.calmTime += subDt;
      if (this.calmTime >= 0.085) {
        this.vx = 0;
        this.vy = 0;
        this.omega = 0;
        this.settled = true;
      }
    } else {
      this.calmTime = 0;
    }
  }

  getHitBox() {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const midLocalX = (this.localMinX + this.localMaxX) * 0.5;
    const midLocalY = (this.localMinY + this.localMaxY) * 0.5;
    return {
      cx: this.x + midLocalX * c - midLocalY * s,
      cy: this.y + midLocalX * s + midLocalY * c,
      width: this.localMaxX - this.localMinX,
      height: this.localMaxY - this.localMinY,
      angle: this.angle,
    };
  }

  getSample() {
    const bounds = computeBounds(this.x, this.y, this.angle, this.hull);
    const height = Math.max(0, this.floorY - bounds.maxY);
    const spanWidth = Math.max(16, bounds.maxX - bounds.minX);
    const midX = (bounds.minX + bounds.maxX) * 0.5;

    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const tipRx = this.tipRel.x * c - this.tipRel.y * s;
    const tipRy = this.tipRel.x * s + this.tipRel.y * c;
    const tipX = this.x + tipRx;
    const tipY = this.y + tipRy;
    const tipHeight = Math.max(0, this.floorY - tipY);
    const tipVx = this.vx - this.omega * tipRy;
    const tipVy = this.vy + this.omega * tipRx;

    const headX = this.x + this.headRel.x * c - this.headRel.y * s;
    const headY = this.y + this.headRel.x * s + this.headRel.y * c;
    const burnFrontX = this.x + this.burnFrontRel.x * c - this.burnFrontRel.y * s;
    const burnFrontY = this.y + this.burnFrontRel.x * s + this.burnFrontRel.y * c;

    const grabX = this.x + this.grabLocalX * c - this.grabLocalY * s;
    const grabY = this.y + this.grabLocalX * s + this.grabLocalY * c;
    const grabSpan = Math.max(1, this.localMaxX - this.localMinX);
    const grabFrac = clamp((this.grabLocalX - this.localMinX) / grabSpan, 0, 1);

    return {
      x: this.x,
      y: this.y,
      dx: this.x - this.restComX,
      dy: this.y - this.restComY,
      angle: this.angle,
      vx: this.vx,
      vy: this.vy,
      omega: this.omega,
      height,
      midX,
      spanWidth,
      tipX,
      tipY,
      tipHeight,
      tipVx,
      tipVy,
      headX,
      headY,
      burnFrontX,
      burnFrontY,
      grabX,
      grabY,
      grabFrac,
      bounds,
      impactFlash: this.impactFlash,
      speed: Math.hypot(this.vx, this.vy),
      settled: this.settled,
    };
  }
}
