// ============================================================================
// Humo Premium® — Generador procedural fotorrealista de cerillas gastadas
// - Utiliza las fotografías macro reales (matchstick-cold.jpg / matchstick-lit.jpg)
//   como atlas de textura (veta de madera, transición tostada, carbón agrietado y
//   cabeza porosa incandescente) para sintetizar una cerilla única en cada carga.
// - Randomiza nivel de desgaste/quemado, curvatura, torsión, longitud, grosor,
//   forma de cabeza, ceniza, tono de madera y constelación de poros incandescentes.
// - Calcula la geometría física exacta (centro de masa, casco de colisión, apoyo
//   equilibrado sobre el suelo y punta exacta de emisión de humo).
// ============================================================================

export const GEN_CANVAS_W = 560;
export const GEN_CANVAS_H = 260;
export const GEN_FLOOR_Y = 224;

// Perfil vertical exacto (topY, botY) de la cerilla dentro de las fotos 1344x756
// Ligeramente retraído hacia el interior para excluir el 100 % del fondo de pizarra
const SRC_PROFILE = [
  { x: 113, top: 557, bot: 600 },
  { x: 140, top: 556, bot: 601 },
  { x: 250, top: 555, bot: 601 },
  { x: 370, top: 556, bot: 601 },
  { x: 432, top: 559, bot: 600 },
  { x: 485, top: 560, bot: 598 },
  { x: 530, top: 561, bot: 595 },
  { x: 572, top: 552, bot: 587 },
  { x: 610, top: 541, bot: 576 },
  { x: 634, top: 531, bot: 571 },
];

// Contorno exacto de la cabeza porosa en 1344x756
const HEAD_BOX = { x: 622, y: 506, w: 104, h: 76 };
const HEAD_PIVOT_IN_BOX = { x: 636 - HEAD_BOX.x, y: 550 - HEAD_BOX.y }; // unión cuello-cabeza
const HEAD_CONTOUR_LOCAL = [
  [628, 533],
  [648, 520],
  [668, 513],
  [686, 511],
  [702, 514],
  [714, 523],
  [720, 536],
  [717, 549],
  [706, 560],
  [689, 568],
  [667, 571],
  [646, 574],
  [629, 571],
].map(([x, y]) => [x - HEAD_BOX.x, y - HEAD_BOX.y]);

// Caché de recortes de cabeza extraídos de las fotos reales (una sola vez por sesión)
let cachedHeadCold = null;
let cachedHeadGlow = null;

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleSourceSpan(srcX) {
  if (srcX <= SRC_PROFILE[0].x) return SRC_PROFILE[0];
  const last = SRC_PROFILE[SRC_PROFILE.length - 1];
  if (srcX >= last.x) return last;

  for (let i = 0; i < SRC_PROFILE.length - 1; i++) {
    const a = SRC_PROFILE[i];
    const b = SRC_PROFILE[i + 1];
    if (srcX >= a.x && srcX <= b.x) {
      const t = (srcX - a.x) / (b.x - a.x);
      return {
        top: lerp(a.top, b.top, t),
        bot: lerp(a.bot, b.bot, t),
      };
    }
  }
  return last;
}

function traceContour(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = (prev[0] + curr[0]) * 0.5;
    const my = (prev[1] + curr[1]) * 0.5;
    ctx.quadraticCurveTo(prev[0], prev[1], mx, my);
  }
  ctx.closePath();
}

function ensureHeadSprites(coldImg, litImg) {
  if (cachedHeadCold && cachedHeadGlow) return;

  const { x, y, w, h } = HEAD_BOX;

  // 1. Cabeza fría recortada con contorno suave (sin pizarra)
  const coldC = document.createElement('canvas');
  coldC.width = w;
  coldC.height = h;
  const cCtx = coldC.getContext('2d');
  cCtx.save();
  traceContour(cCtx, HEAD_CONTOUR_LOCAL);
  cCtx.clip();
  cCtx.drawImage(coldImg, x, y, w, h, 0, 0, w, h);
  cCtx.restore();

  // 2. Delta real de incandescencia (lit - cold) de los poros de la cabeza
  const litC = document.createElement('canvas');
  litC.width = w;
  litC.height = h;
  const lCtx = litC.getContext('2d');
  lCtx.save();
  traceContour(lCtx, HEAD_CONTOUR_LOCAL);
  lCtx.clip();
  lCtx.drawImage(litImg, x, y, w, h, 0, 0, w, h);
  lCtx.restore();

  const coldData = cCtx.getImageData(0, 0, w, h);
  const litData = lCtx.getImageData(0, 0, w, h);
  const glowC = document.createElement('canvas');
  glowC.width = w;
  glowC.height = h;
  const gCtx = glowC.getContext('2d');
  const glowData = gCtx.createImageData(w, h);

  const cd = coldData.data;
  const ld = litData.data;
  const gd = glowData.data;

  for (let i = 0; i < cd.length; i += 4) {
    const a = cd[i + 3];
    if (a < 8) continue;
    const dr = Math.max(0, ld[i] - cd[i]);
    const dg = Math.max(0, ld[i + 1] - cd[i + 1]);
    const db = Math.max(0, ld[i + 2] - cd[i + 2]);
    // Aislar solo los píxeles cálidos incandescentes (rojos/naranjas sobre el carbón)
    const warmth = dr - db * 0.65;
    if (warmth > 8) {
      const boost = 1.35;
      gd[i] = Math.min(255, Math.round(dr * boost));
      gd[i + 1] = Math.min(255, Math.round(dg * boost * 0.92));
      gd[i + 2] = Math.min(255, Math.round(db * 0.55));
      gd[i + 3] = Math.min(255, Math.round(Math.min(1, warmth / 55) * a));
    }
  }
  gCtx.putImageData(glowData, 0, 0);

  cachedHeadCold = coldC;
  cachedHeadGlow = glowC;
}

/**
 * Crea un perfil orgánico único de desgaste, curvatura y proporciones.
 */
function pickMatchTraits() {
  // Arquetipo de desgaste/forma para garantizar variedad visual real entre cargas
  const r = Math.random();
  let burnRatio;
  let bendAmount;
  let kinkAmp;

  if (r < 0.28) {
    // Poco gastada: mucha madera limpia, cuello carbonizado corto
    burnRatio = randRange(0.16, 0.29);
    bendAmount = randRange(-4, 24);
    kinkAmp = randRange(-4, 5);
  } else if (r < 0.58) {
    // Clásica medio quemada con curva ascendente variada
    burnRatio = randRange(0.36, 0.54);
    bendAmount = randRange(14, 56);
    kinkAmp = randRange(-8, 10);
  } else if (r < 0.86) {
    // Muy consumida y retorcida: poca madera intacta, largo tramo carbonizado y curvado
    burnRatio = randRange(0.60, 0.78);
    bendAmount = randRange(20, 68);
    kinkAmp = randRange(-14, 15);
  } else {
    // Recta o levemente caída hacia delante (cerilla rígida / menos retorcida)
    burnRatio = randRange(0.24, 0.62);
    bendAmount = randRange(-12, 8);
    kinkAmp = randRange(-4, 5);
  }

  return {
    burnRatio,
    lengthScale: randRange(0.82, 1.18),
    thicknessScale: randRange(0.86, 1.14),
    bendAmount,
    bendPower: randRange(1.5, 2.35),
    kinkAmp,
    kinkFreq: randRange(1.1, 2.2),
    kinkPhase: randRange(0, Math.PI * 2),
    charThinning: randRange(0.52, 0.84),
    scorchWidth: randRange(0.08, 0.17),
    roughSeed1: randRange(0, Math.PI * 2),
    roughSeed2: randRange(0, Math.PI * 2),
    headScaleX: randRange(0.84, 1.16),
    headScaleY: randRange(0.84, 1.15),
    headTilt: randRange(-0.16, 0.20),
    headFlipY: Math.random() < 0.5,
    woodGrainShift: randRange(0, 62),
    woodTint: randRange(-1, 1), // -1 más pálida/fría, +1 más tostada/cálida
    ashAmount: Math.random() < 0.65 ? randRange(0.08, 0.44) : 0,
    endBevel: randRange(-3.5, 3.5),
    emberIntensity: randRange(0.82, 1.18),
    emberCount: 5 + Math.floor(Math.random() * 6),
    neckEmberCrack: Math.random() < 0.42,
  };
}

/**
 * Encuentra el ángulo de equilibrio estático del borde inferior del casco convexo
 * que abarca la coordenada horizontal del centro de masa (comX), de modo que
 * la cerilla apoye completamente estable y a ras del suelo sin flotar ni hundirse.
 */
function findEquilibriumSupport(bottomPoints, comX) {
  let bestLeft = null;
  let bestRight = null;
  let bestSpan = -1;

  for (let i = 0; i < bottomPoints.length; i++) {
    const a = bottomPoints[i];
    if (a.x >= comX - 4) continue;
    for (let j = 0; j < bottomPoints.length; j++) {
      const b = bottomPoints[j];
      if (b.x <= comX + 4) continue;

      // Comprobar que ningún otro punto queda por debajo de la recta a-b
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      let valid = true;
      for (let k = 0; k < bottomPoints.length; k++) {
        const p = bottomPoints[k];
        const lineY = a.y + ((p.x - a.x) / dx) * dy;
        if (p.y > lineY + 1.2) {
          valid = false;
          break;
        }
      }

      if (valid && dx > bestSpan) {
        bestSpan = dx;
        bestLeft = a;
        bestRight = b;
      }
    }
  }

  if (!bestLeft || !bestRight) {
    return 0;
  }
  return Math.atan2(bestRight.y - bestLeft.y, bestRight.x - bestLeft.x);
}

function buildSpineAndGeometry(traits) {
  const N = 150;
  const shaftLen = 330 * traits.lengthScale;
  const baseHalfH = 14.0 * traits.thicknessScale;
  const woodEnd = 1 - traits.burnRatio;

  // 1. Construir la espina en espacio local (madera recta + tramo carbonizado curvado)
  const rawPts = [];
  let curX = 0;
  const ds = 1 / N;
  const stepLen = shaftLen * ds;

  let prevY = 0;
  for (let i = 0; i <= N; i++) {
    const s = i * ds;
    let y = 0;

    if (s > woodEnd) {
      const u = (s - woodEnd) / Math.max(0.05, 1 - woodEnd);
      const curl = -traits.bendAmount * Math.pow(u, traits.bendPower);
      const kink =
        traits.kinkAmp *
        Math.sin(u * Math.PI * traits.kinkFreq + traits.kinkPhase) *
        u *
        u;
      y = curl + kink;
    }

    if (i > 0) {
      const dy = y - prevY;
      // Preservar longitud de arco real cuando el carbón se curva mucho
      const dx = Math.sqrt(Math.max(stepLen * stepLen * 0.25, stepLen * stepLen - dy * dy));
      curX += dx;
    }
    prevY = y;

    // Grosor local: madera firme -> contracción orgánica irregular del carbón
    let halfH = baseHalfH;
    if (s > woodEnd - 0.04) {
      const charU = clamp((s - (woodEnd - 0.04)) / Math.max(0.08, 1.04 - woodEnd), 0, 1);
      const smooth = charU * charU * (3 - 2 * charU);
      const shrink = lerp(1.0, traits.charThinning, smooth);
      // Irregularidad micro-orgánica del carbón agrietado
      const bump =
        1 +
        smooth *
          (0.10 * Math.sin(charU * 14.5 + traits.roughSeed1) +
            0.06 * Math.cos(charU * 27.0 + traits.roughSeed2));
      // Leve estrechamiento justo antes de la cabeza porosa
      const waist = 1 - 0.14 * Math.exp(-Math.pow((s - 0.94) / 0.09, 2));
      halfH = baseHalfH * shrink * bump * waist;
    } else if (s < 0.04) {
      // Leve biselado natural en el corte izquierdo de la madera
      halfH = baseHalfH * lerp(0.95, 1.0, s / 0.04);
    }

    rawPts.push({ s, x: curX, y, halfH });
  }

  // Calcular tangentes en cada punto de la espina
  for (let i = 0; i <= N; i++) {
    const p0 = rawPts[Math.max(0, i - 2)];
    const p1 = rawPts[Math.min(N, i + 2)];
    rawPts[i].ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  }

  const tipNode = rawPts[N];
  const headScale = 0.56 * traits.thicknessScale;
  const headSX = headScale * traits.headScaleX;
  const headSY = headScale * traits.headScaleY;
  const flipSignY = traits.headFlipY ? -1 : 1;
  // En la foto original la cabeza apunta -0.34 rad hacia arriba; al espejar en Y apunta +0.34 rad
  const headAngle = tipNode.ang + 0.34 * flipSignY + traits.headTilt;

  // Transformar el contorno de la cabeza al espacio local de la espina
  const hc = Math.cos(headAngle);
  const hs = Math.sin(headAngle);
  const headWorldPts = HEAD_CONTOUR_LOCAL.map(([lx, ly]) => {
    const rx = (lx - HEAD_PIVOT_IN_BOX.x) * headSX;
    const ry = (ly - HEAD_PIVOT_IN_BOX.y) * headSY * flipSignY;
    return {
      x: tipNode.x + rx * hc - ry * hs,
      y: tipNode.y + rx * hs + ry * hc,
    };
  });

  // Centro de la cabeza (para masa y emisión)
  let headCx = 0;
  let headCy = 0;
  for (const p of headWorldPts) {
    headCx += p.x;
    headCy += p.y;
  }
  headCx /= headWorldPts.length;
  headCy /= headWorldPts.length;

  // 2. Centro de masa ponderado (madera densa > cabeza > carbón ligero)
  let sumM = 0;
  let sumMx = 0;
  let sumMy = 0;
  for (let i = 0; i <= N; i += 2) {
    const p = rawPts[i];
    const density = p.s <= woodEnd ? 1.0 : 0.24;
    const m = density * p.halfH;
    sumM += m;
    sumMx += m * p.x;
    sumMy += m * p.y;
  }
  const headMass = 14 * traits.thicknessScale * traits.headScaleX * traits.headScaleY;
  sumM += headMass;
  sumMx += headMass * headCx;
  sumMy += headMass * headCy;

  let rawComX = sumMx / sumM;
  let rawComY = sumMy / sumM;

  // 3. Puntos candidatos del contorno inferior para nivelar exactamente al suelo
  const bottomCandidates = [];
  for (let i = 0; i <= N; i += 8) {
    const p = rawPts[i];
    const nx = -Math.sin(p.ang);
    const ny = Math.cos(p.ang);
    bottomCandidates.push({
      x: p.x + nx * p.halfH,
      y: p.y + ny * p.halfH,
    });
  }
  for (const p of headWorldPts) {
    bottomCandidates.push(p);
  }

  // Asegurar que el CoM siempre queda dentro del soporte horizontal de la cerilla
  const minBotX = Math.min(...bottomCandidates.map((p) => p.x));
  const maxBotX = Math.max(...bottomCandidates.map((p) => p.x));
  rawComX = clamp(rawComX, minBotX + 18, maxBotX - 18);

  const eqAngle = findEquilibriumSupport(bottomCandidates, rawComX);
  const rc = Math.cos(-eqAngle);
  const rs = Math.sin(-eqAngle);

  const rotPt = (x, y) => ({
    x: x * rc - y * rs,
    y: x * rs + y * rc,
  });

  // Rotar espina y cabeza al ángulo de equilibrio estático
  const leveledPts = rawPts.map((p) => {
    const r = rotPt(p.x, p.y);
    return { s: p.s, x: r.x, y: r.y, halfH: p.halfH, ang: p.ang - eqAngle };
  });
  const leveledHeadPts = headWorldPts.map((p) => rotPt(p.x, p.y));
  const leveledHeadAngle = headAngle - eqAngle;
  const leveledCom = rotPt(rawComX, rawComY);

  // Calcular bounding box para centrar horizontalmente y apoyar exactamente en GEN_FLOOR_Y
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const expand = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (const p of leveledPts) {
    const nx = -Math.sin(p.ang);
    const ny = Math.cos(p.ang);
    expand(p.x + nx * p.halfH, p.y + ny * p.halfH);
    expand(p.x - nx * p.halfH, p.y - ny * p.halfH);
  }
  for (const p of leveledHeadPts) {
    expand(p.x, p.y);
  }

  const offsetX = GEN_CANVAS_W * 0.5 - (minX + maxX) * 0.5;
  const offsetY = GEN_FLOOR_Y - maxY;

  const spine = leveledPts.map((p) => ({
    s: p.s,
    x: p.x + offsetX,
    y: p.y + offsetY,
    halfH: p.halfH,
    ang: p.ang,
  }));
  const headPoly = leveledHeadPts.map((p) => ({
    x: p.x + offsetX,
    y: p.y + offsetY,
  }));
  const comX = leveledCom.x + offsetX;
  const comY = leveledCom.y + offsetY;

  // Centro de la cabeza porosa y frente exacto donde se apagó la llama (unión madera-carbón)
  let headMinY = Infinity;
  let headSumX = 0;
  let headSumY = 0;
  for (const p of headPoly) {
    if (p.y < headMinY) headMinY = p.y;
    headSumX += p.x;
    headSumY += p.y;
  }
  const headCenterX = headSumX / headPoly.length;
  const headCenterY = headSumY / headPoly.length;

  const burnFrontS = clamp(woodEnd + 0.035, 0.08, 0.98);
  const burnFrontNode = spine[clamp(Math.round(burnFrontS * N), 0, N)];
  const burnFrontX = burnFrontNode.x + Math.sin(burnFrontNode.ang) * burnFrontNode.halfH * 0.45;
  const burnFrontY = burnFrontNode.y - Math.cos(burnFrontNode.ang) * burnFrontNode.halfH * 0.45;

  // El humo sale exactamente desde donde se extinguió la cerilla (frente de combustión),
  // y solo desde la cabeza si únicamente llegó a prenderse la punta
  const onlyHeadBurned = traits.burnRatio <= 0.14;
  const tipX = onlyHeadBurned ? headCenterX : burnFrontX;
  const tipY = onlyHeadBurned ? lerp(headMinY, headCenterY, 0.34) : burnFrontY;

  // Construir casco de colisión compacto (contorno superior e inferior real de esta cerilla)
  // relativo al CoM para colisiones precisas a cualquier ángulo (incluyendo volteada)
  const hullRaw = [];
  const sampleIdxs = [0, Math.round(N * woodEnd), Math.round(N * 0.65), Math.round(N * 0.85), N];
  for (const idx of sampleIdxs) {
    const p = spine[clamp(idx, 0, N)];
    const nx = -Math.sin(p.ang);
    const ny = Math.cos(p.ang);
    hullRaw.push({ x: p.x + nx * p.halfH, y: p.y + ny * p.halfH });
    hullRaw.push({ x: p.x - nx * p.halfH, y: p.y - ny * p.halfH });
  }
  // Añadir los extremos superior, derecho e inferior de la cabeza
  let hTop = headPoly[0];
  let hRight = headPoly[0];
  let hBot = headPoly[0];
  for (const p of headPoly) {
    if (p.y < hTop.y) hTop = p;
    if (p.x > hRight.x) hRight = p;
    if (p.y > hBot.y) hBot = p;
  }
  hullRaw.push(hTop, hRight, hBot);

  const hullPoints = hullRaw.map((p) => ({
    x: p.x - comX,
    y: p.y - comY,
  }));

  return {
    spine,
    woodEnd,
    burnFrontNode,
    burnFrontX,
    burnFrontY,
    headPoly,
    headCenterX,
    headCenterY,
    headAngle: leveledHeadAngle,
    headSX,
    headSY,
    flipSignY,
    geometry: {
      width: GEN_CANVAS_W,
      height: GEN_CANVAS_H,
      comX,
      comY,
      floorY: GEN_FLOOR_Y,
      tipX,
      tipY,
      headX: headCenterX,
      headY: headCenterY,
      burnFrontX,
      burnFrontY,
      stickLeftX: minX + offsetX,
      stickRightX: maxX + offsetX,
      stickTopY: minY + offsetY,
      stickBotY: maxY + offsetY,
      hullPoints,
    },
  };
}

function paintColdMatch(ctx, coldImg, traits, built) {
  const { spine, woodEnd, headAngle, headSX, headSY, flipSignY } = built;
  const N = spine.length - 1;

  ctx.clearRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scorchHalf = traits.scorchWidth * 0.5;
  const woodLimit = Math.max(0.08, woodEnd - scorchHalf);
  const charStart = Math.min(0.92, woodEnd + scorchHalf);

  // 1. Pintar el cuerpo (madera + transición tostada + carbón agrietado) por láminas de la foto real
  for (let i = 0; i < N; i++) {
    const p0 = spine[i];
    const p1 = spine[i + 1];
    const s = (p0.s + p1.s) * 0.5;
    const mx = (p0.x + p1.x) * 0.5;
    const my = (p0.y + p1.y) * 0.5;
    const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const halfH = (p0.halfH + p1.halfH) * 0.5;

    let srcX;
    if (s <= woodLimit) {
      const u = s / Math.max(0.05, woodLimit);
      // Mapear la veta de madera con leve desplazamiento aleatorio para que no se repita
      srcX = 115 + traits.woodGrainShift + u * (364 - 115 - traits.woodGrainShift);
    } else if (s <= charStart) {
      const u = (s - woodLimit) / Math.max(0.02, charStart - woodLimit);
      srcX = lerp(364, 462, u);
    } else {
      const u = (s - charStart) / Math.max(0.05, 1 - charStart);
      srcX = lerp(462, 626, u);
    }

    const span = sampleSourceSpan(srcX);
    const srcY = span.top;
    const srcH = Math.max(8, span.bot - span.top);
    const sliceW = segLen + 2.4;

    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(p0.ang);

    // Leve biselado en el extremo izquierdo de la madera
    if (i === 0 && Math.abs(traits.endBevel) > 0.4) {
      ctx.transform(1, 0, traits.endBevel * 0.04, 1, 0, 0);
    }

    ctx.drawImage(
      coldImg,
      srcX - 1.5,
      srcY,
      3.5,
      srcH,
      -sliceW * 0.5,
      -halfH,
      sliceW,
      halfH * 2
    );
    ctx.restore();
  }

  // 2. Acoplar la cabeza porosa carbonizada real al extremo del cuello
  const tipNode = spine[N];
  ctx.save();
  ctx.translate(tipNode.x, tipNode.y);
  ctx.rotate(headAngle);
  ctx.scale(headSX, headSY * flipSignY);
  ctx.drawImage(cachedHeadCold, -HEAD_PIVOT_IN_BOX.x, -HEAD_PIVOT_IN_BOX.y);
  ctx.restore();

  // 3. Matices orgánicos de desgaste recortados a la silueta real (source-atop)
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';

  // 3a. Variación sutil de tono en la madera (abedul pálido <-> pino cálido)
  const woodEndPt = spine[clamp(Math.round(woodEnd * N), 1, N)];
  const startPt = spine[0];
  const woodGrad = ctx.createLinearGradient(startPt.x, startPt.y, woodEndPt.x, woodEndPt.y);
  if (traits.woodTint >= 0) {
    const a = traits.woodTint * 0.16;
    woodGrad.addColorStop(0, `rgba(178, 112, 54, ${a.toFixed(3)})`);
    woodGrad.addColorStop(0.85, `rgba(148, 86, 36, ${(a * 0.9).toFixed(3)})`);
    woodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    const a = -traits.woodTint * 0.13;
    woodGrad.addColorStop(0, `rgba(218, 224, 232, ${a.toFixed(3)})`);
    woodGrad.addColorStop(0.85, `rgba(195, 200, 210, ${(a * 0.8).toFixed(3)})`);
    woodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  }
  ctx.fillStyle = woodGrad;
  ctx.fillRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);

  // 3b. Pátina sutil de ceniza gris-plata en la zona carbonizada superior (si toca)
  if (traits.ashAmount > 0.04) {
    const ashSteps = 18;
    for (let k = 0; k < ashSteps; k++) {
      const s = lerp(woodEnd + 0.08, 0.98, Math.random());
      const node = spine[clamp(Math.round(s * N), 0, N)];
      const nx = Math.sin(node.ang);
      const ny = -Math.cos(node.ang);
      const ax = node.x + nx * node.halfH * randRange(0.2, 0.95) + randRange(-5, 5);
      const ay = node.y + ny * node.halfH * randRange(0.2, 0.95) + randRange(-3, 3);
      const r = randRange(3.5, 11);
      const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, r);
      const alpha = traits.ashAmount * randRange(0.14, 0.32);
      g.addColorStop(0, `rgba(175, 178, 184, ${alpha.toFixed(3)})`);
      g.addColorStop(1, 'rgba(175, 178, 184, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ax, ay, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function paintLitMatch(litCtx, coldCanvas, traits, built) {
  const {
    spine,
    woodEnd,
    burnFrontNode,
    headCenterX,
    headCenterY,
    headAngle,
    headSX,
    headSY,
    flipSignY,
  } = built;
  const N = spine.length - 1;
  const tipNode = spine[N];

  // Base 100 % idéntica al canvas frío para un apagado sin saltos
  litCtx.clearRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);
  litCtx.drawImage(coldCanvas, 0, 0);

  litCtx.save();
  litCtx.globalCompositeOperation = 'source-atop';

  const glowLayer = document.createElement('canvas');
  glowLayer.width = GEN_CANVAS_W;
  glowLayer.height = GEN_CANVAS_H;
  const gCtx = glowLayer.getContext('2d');

  // 1. La cabeza porosa solo conserva brasa viva si el fuego se apagó muy cerca de ella;
  //    si la cerilla ardió a lo largo de la madera, la cabeza ya se enfrió a carbón negro.
  const headHeat = clamp(1 - (traits.burnRatio - 0.12) / 0.28, 0, 1);
  if (headHeat > 0.03) {
    gCtx.save();
    gCtx.translate(tipNode.x, tipNode.y);
    gCtx.rotate(headAngle + randRange(-0.12, 0.12));
    gCtx.scale(headSX * randRange(0.92, 1.06), headSY * flipSignY * randRange(0.92, 1.06));
    gCtx.globalAlpha = clamp(0.78 * traits.emberIntensity * headHeat, 0, 1);
    gCtx.drawImage(cachedHeadGlow, -HEAD_PIVOT_IN_BOX.x, -HEAD_PIVOT_IN_BOX.y);
    gCtx.restore();

    const headRadius = 22 * traits.thicknessScale * ((traits.headScaleX + traits.headScaleY) * 0.5);
    for (let i = 0; i < traits.emberCount; i++) {
      const a = randRange(0, Math.PI * 2);
      const dist = Math.sqrt(Math.random()) * headRadius * 0.72;
      const px = headCenterX + Math.cos(a) * dist * 1.12;
      const py = headCenterY + Math.sin(a) * dist * 0.85;
      const rad = randRange(2.4, 7.2) * traits.thicknessScale;
      const strength = randRange(0.35, 0.85) * traits.emberIntensity * headHeat;

      const grad = gCtx.createRadialGradient(px, py, 0, px, py, rad);
      grad.addColorStop(0, `rgba(255, 178, 92, ${(strength * 0.72).toFixed(3)})`);
      grad.addColorStop(0.35, `rgba(242, 86, 26, ${(strength * 0.78).toFixed(3)})`);
      grad.addColorStop(0.75, `rgba(176, 36, 8, ${(strength * 0.35).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(120, 18, 0, 0)');
      gCtx.fillStyle = grad;
      gCtx.beginPath();
      gCtx.arc(px, py, rad, 0, Math.PI * 2);
      gCtx.fill();
    }
  }

  // 2. Anillo de brasa viva justo en el frente donde se apagó la llama (unión madera-carbón)
  if (traits.burnRatio > 0.1 && burnFrontNode) {
    const frontStrength = clamp(0.92 * traits.emberIntensity, 0.72, 1.0);
    const frontRadius = 20 * traits.thicknessScale;
    const fg = gCtx.createRadialGradient(
      burnFrontNode.x,
      burnFrontNode.y,
      0,
      burnFrontNode.x,
      burnFrontNode.y,
      frontRadius
    );
    fg.addColorStop(0, `rgba(255, 198, 108, ${(frontStrength * 0.86).toFixed(3)})`);
    fg.addColorStop(0.36, `rgba(244, 92, 24, ${(frontStrength * 0.82).toFixed(3)})`);
    fg.addColorStop(0.72, `rgba(174, 34, 8, ${(frontStrength * 0.42).toFixed(3)})`);
    fg.addColorStop(1, 'rgba(110, 16, 0, 0)');
    gCtx.fillStyle = fg;
    gCtx.beginPath();
    gCtx.arc(burnFrontNode.x, burnFrontNode.y, frontRadius, 0, Math.PI * 2);
    gCtx.fill();

    // Micro-poros incandescentes en el borde recién carbonizado justo detrás del frente
    const crackCount = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < crackCount; i++) {
      const s = clamp(woodEnd + randRange(0.015, 0.09), 0.05, 0.98);
      const node = spine[clamp(Math.round(s * N), 0, N)];
      const nx = Math.sin(node.ang);
      const ny = -Math.cos(node.ang);
      const off = randRange(-0.75, 0.75) * node.halfH;
      const px = node.x + nx * off + randRange(-2.5, 2.5);
      const py = node.y + ny * off + randRange(-2, 2);
      const rad = randRange(2.8, 6.8) * traits.thicknessScale;
      const str = randRange(0.45, 0.88) * traits.emberIntensity;

      const cg = gCtx.createRadialGradient(px, py, 0, px, py, rad);
      cg.addColorStop(0, `rgba(255, 184, 96, ${(str * 0.76).toFixed(3)})`);
      cg.addColorStop(0.42, `rgba(240, 84, 22, ${(str * 0.75).toFixed(3)})`);
      cg.addColorStop(0.78, `rgba(168, 32, 8, ${(str * 0.34).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(110, 14, 0, 0)');
      gCtx.fillStyle = cg;
      gCtx.beginPath();
      gCtx.arc(px, py, rad, 0, Math.PI * 2);
      gCtx.fill();
    }
  }

  // 3. Ocasionalmente, una pequeña veta roja viva en el tramo carbonizado cercano al frente
  if (traits.neckEmberCrack) {
    const crackS = clamp(woodEnd + randRange(0.08, 0.16), 0.1, 0.96);
    const neckNode = spine[clamp(Math.round(crackS * N), 0, N)];
    const r = randRange(5, 10);
    const grad = gCtx.createRadialGradient(neckNode.x, neckNode.y, 0, neckNode.x, neckNode.y, r);
    grad.addColorStop(0, 'rgba(235, 84, 24, 0.56)');
    grad.addColorStop(0.55, 'rgba(165, 38, 10, 0.24)');
    grad.addColorStop(1, 'rgba(120, 16, 0, 0)');
    gCtx.fillStyle = grad;
    gCtx.beginPath();
    gCtx.arc(neckNode.x, neckNode.y, r, 0, Math.PI * 2);
    gCtx.fill();
  }

  // Componer el resplandor respetando estrictamente la silueta de la cerilla
  litCtx.drawImage(glowLayer, 0, 0);
  litCtx.globalCompositeOperation = 'lighter';
  litCtx.globalAlpha = 0.28;
  litCtx.drawImage(glowLayer, 0, 0);
  litCtx.restore();
}

/**
 * Genera una cerilla única (fotorrealista) en los dos canvas dados y devuelve
 * su geometría física exacta para la simulación de caída y el emisor de humo.
 */
export function generateProceduralMatch({ coldImg, litImg, coldCanvas, litCanvas }) {
  ensureHeadSprites(coldImg, litImg);

  coldCanvas.width = GEN_CANVAS_W;
  coldCanvas.height = GEN_CANVAS_H;
  litCanvas.width = GEN_CANVAS_W;
  litCanvas.height = GEN_CANVAS_H;

  const traits = pickMatchTraits();
  const built = buildSpineAndGeometry(traits);

  const coldCtx = coldCanvas.getContext('2d');
  const litCtx = litCanvas.getContext('2d');

  paintColdMatch(coldCtx, coldImg, traits, built);
  paintLitMatch(litCtx, coldCanvas, traits, built);

  return {
    traits,
    geometry: built.geometry,
  };
}

// ============================================================================
// Cerilla nueva (sin quemar) con combustión progresiva en tiempo real
// - Base de madera anclada para que nunca salte en los dedos ni en el suelo al arder
// - Cabeza de fósforo rojo carmesí mate que se carboniza al prender
// - El frente de fuego avanza por la madera, carbonizándola y curvándola al vuelo
// ============================================================================

function paintFreshPhosphorusHead(ctx, tipNode, traits, alpha = 1) {
  if (alpha <= 0.005) return;

  const rx = 25.5 * traits.thicknessScale * traits.headScaleX;
  const ry = 17.5 * traits.thicknessScale * traits.headScaleY;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(tipNode.x + 12 * traits.thicknessScale, tipNode.y);
  ctx.rotate(tipNode.ang + traits.headTilt * 0.25);

  // Silueta orgánica de gota de fósforo rodeando ligeramente el cuello de madera
  ctx.beginPath();
  ctx.moveTo(-rx * 0.92, -ry * 0.62);
  ctx.bezierCurveTo(-rx * 0.25, -ry * 1.12, rx * 0.72, -ry * 1.02, rx * 0.96, -ry * 0.16);
  ctx.bezierCurveTo(rx * 1.04, ry * 0.22, rx * 0.88, ry * 0.82, rx * 0.22, ry * 0.96);
  ctx.bezierCurveTo(-rx * 0.38, ry * 1.04, -rx * 0.84, ry * 0.76, -rx * 0.96, ry * 0.52);
  ctx.bezierCurveTo(-rx * 1.06, ry * 0.14, -rx * 1.04, -ry * 0.28, -rx * 0.92, -ry * 0.62);
  ctx.closePath();

  // Sombreado direccional de estudio (coherente con la veta de madera de matchstick-cold.jpg)
  const grad = ctx.createRadialGradient(-rx * 0.18, -ry * 0.36, ry * 0.12, 0, 0, rx * 1.12);
  grad.addColorStop(0, '#c03a2b');
  grad.addColorStop(0.32, '#992219');
  grad.addColorStop(0.72, '#69130f');
  grad.addColorStop(1, '#330705');
  ctx.fillStyle = grad;
  ctx.fill();

  // Micro-textura mineral mate (fósforo granulado) recortada al contorno
  ctx.save();
  ctx.clip();
  for (let i = 0; i < traits.headGrains.length; i++) {
    const g = traits.headGrains[i];
    ctx.fillStyle = g.light
      ? `rgba(235, 130, 102, ${g.a.toFixed(3)})`
      : `rgba(24, 4, 4, ${g.a.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(g.ux * rx, g.uy * ry, g.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sutil brillo cálido superior izquierdo
  const sheen = ctx.createRadialGradient(-rx * 0.26, -ry * 0.42, 0, -rx * 0.26, -ry * 0.42, rx * 0.56);
  sheen.addColorStop(0, 'rgba(255, 198, 168, 0.22)');
  sheen.addColorStop(1, 'rgba(255, 198, 168, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-rx * 1.2, -ry * 1.2, rx * 2.4, ry * 2.4);

  // Sombra de contacto sutil en la unión con la madera
  const neckShade = ctx.createLinearGradient(-rx * 1.05, 0, -rx * 0.55, 0);
  neckShade.addColorStop(0, 'rgba(18, 5, 4, 0.42)');
  neckShade.addColorStop(1, 'rgba(18, 5, 4, 0)');
  ctx.fillStyle = neckShade;
  ctx.fillRect(-rx * 1.1, -ry * 1.1, rx * 0.7, ry * 2.2);
  ctx.restore();

  ctx.restore();
}

function pickFreshMatchTraits() {
  const headGrains = [];
  for (let i = 0; i < 34; i++) {
    const a = randRange(0, Math.PI * 2);
    const d = Math.sqrt(Math.random()) * 0.9;
    headGrains.push({
      ux: Math.cos(a) * d,
      uy: Math.sin(a) * d,
      r: randRange(0.9, 2.3),
      a: randRange(0.08, 0.24),
      light: Math.random() < 0.35,
    });
  }

  const embers = [];
  const emberCount = 6 + Math.floor(Math.random() * 5);
  for (let i = 0; i < emberCount; i++) {
    embers.push({
      a: randRange(0, Math.PI * 2),
      distFrac: Math.sqrt(Math.random()) * 0.72,
      rad: randRange(2.4, 6.8),
      strength: randRange(0.42, 0.9),
    });
  }

  const ashSpots = [];
  for (let i = 0; i < 16; i++) {
    ashSpots.push({
      u: randRange(0.08, 0.96),
      normalFrac: randRange(0.2, 0.9),
      jx: randRange(-4, 4),
      jy: randRange(-2.5, 2.5),
      r: randRange(3.2, 9.5),
      alpha: randRange(0.12, 0.28),
    });
  }

  return {
    lengthScale: randRange(0.96, 1.08),
    thicknessScale: randRange(0.94, 1.06),
    maxBendAmount: randRange(24, 54), // siempre se curva suavemente hacia arriba al carbonizarse
    bendPower: randRange(1.55, 2.2),
    kinkAmp: randRange(-6, 7),
    kinkFreq: randRange(1.2, 2.0),
    kinkPhase: randRange(0, Math.PI * 2),
    charThinning: randRange(0.56, 0.78),
    scorchWidth: randRange(0.08, 0.13),
    roughSeed1: randRange(0, Math.PI * 2),
    roughSeed2: randRange(0, Math.PI * 2),
    headScaleX: randRange(0.92, 1.08),
    headScaleY: randRange(0.92, 1.06),
    headTilt: randRange(-0.12, 0.16),
    headFlipY: Math.random() < 0.5,
    woodGrainShift: randRange(0, 56),
    woodTint: randRange(-0.55, 0.65),
    ashAmount: randRange(0.14, 0.36),
    endBevel: randRange(-2.4, 2.4),
    emberIntensity: randRange(0.92, 1.18),
    headGrains,
    embers,
    ashSpots,
  };
}

/**
 * Crea una sesión de cerilla nueva (intacta) capaz de re-renderizarse en tiempo real
 * conforme arde y se consume desde la cabeza hacia la base de madera.
 */
export function createFreshMatchSession({ coldImg, litImg, coldCanvas, litCanvas }) {
  ensureHeadSprites(coldImg, litImg);

  coldCanvas.width = GEN_CANVAS_W;
  coldCanvas.height = GEN_CANVAS_H;
  litCanvas.width = GEN_CANVAS_W;
  litCanvas.height = GEN_CANVAS_H;

  const coldCtx = coldCanvas.getContext('2d');
  const litCtx = litCanvas.getContext('2d');

  // Buffer reutilizable para el resplandor de brasa sin crear canvas nuevos en cada fotograma
  const glowLayer = document.createElement('canvas');
  glowLayer.width = GEN_CANVAS_W;
  glowLayer.height = GEN_CANVAS_H;
  const gCtx = glowLayer.getContext('2d');

  const traits = pickFreshMatchTraits();
  const N = 120;
  const shaftLen = 330 * traits.lengthScale;
  const baseHalfH = 14.0 * traits.thicknessScale;

  // Ancla fija de la base de madera: la zona sin quemar apoya exactamente en GEN_FLOOR_Y
  const baseX = GEN_CANVAS_W * 0.5 - shaftLen * 0.5 - 12;
  const baseY = GEN_FLOOR_Y - baseHalfH;
  const fixedComX = baseX + shaftLen * 0.52;
  const fixedComY = baseY;

  function render(burnProgress = 0, { isBurning = false } = {}) {
    const bp = clamp(burnProgress, 0, 0.88);
    // 0..0.075: carbonización rápida de la cabeza; >0.05: avance del carbón por el palito
    const headChar = clamp(bp / 0.075, 0, 1);
    const shaftBurn = clamp((bp - 0.03) / 0.85, 0, 0.82);
    const woodEnd = 1 - shaftBurn;

    const spine = [];
    const ds = 1 / N;
    const stepLen = shaftLen * ds;
    let curX = baseX;
    let prevY = baseY;

    // La curvatura crece de forma progresiva conforme avanza la carbonización
    const effectiveBend = traits.maxBendAmount * Math.pow(clamp(shaftBurn / 0.72, 0, 1), 1.15);

    for (let i = 0; i <= N; i++) {
      const s = i * ds;
      let y = baseY;

      if (shaftBurn > 0.005 && s > woodEnd) {
        const u = (s - woodEnd) / Math.max(0.05, 1 - woodEnd);
        const curl = -effectiveBend * Math.pow(u, traits.bendPower);
        const kink =
          traits.kinkAmp *
          Math.sin(u * Math.PI * traits.kinkFreq + traits.kinkPhase) *
          u *
          u *
          clamp(shaftBurn / 0.4, 0, 1);
        y = baseY + Math.min(0, curl + kink);
      }

      if (i > 0) {
        const dy = y - prevY;
        const dx = Math.sqrt(Math.max(stepLen * stepLen * 0.25, stepLen * stepLen - dy * dy));
        curX += dx;
      }
      prevY = y;

      let halfH = baseHalfH;
      if (shaftBurn > 0.005 && s > woodEnd - 0.04) {
        const charU = clamp((s - (woodEnd - 0.04)) / Math.max(0.08, 1.04 - woodEnd), 0, 1);
        const smooth = charU * charU * (3 - 2 * charU);
        const shrink = lerp(1.0, traits.charThinning, smooth);
        const bump =
          1 +
          smooth *
            (0.09 * Math.sin(charU * 14.5 + traits.roughSeed1) +
              0.05 * Math.cos(charU * 27.0 + traits.roughSeed2));
        const waist = 1 - 0.12 * Math.exp(-Math.pow((s - 0.94) / 0.09, 2)) * headChar;
        halfH = baseHalfH * shrink * bump * waist;
      } else if (s < 0.04) {
        halfH = baseHalfH * lerp(0.95, 1.0, s / 0.04);
      }

      spine.push({ s, x: curX, y, halfH, ang: 0 });
    }

    for (let i = 0; i <= N; i++) {
      const p0 = spine[Math.max(0, i - 2)];
      const p1 = spine[Math.min(N, i + 2)];
      spine[i].ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    }

    const tipNode = spine[N];
    const headScale = 0.56 * traits.thicknessScale;
    const headSX = headScale * traits.headScaleX;
    const headSY = headScale * traits.headScaleY;
    const flipSignY = traits.headFlipY ? -1 : 1;
    const headAngle = tipNode.ang + 0.34 * flipSignY + traits.headTilt;

    // 1. Pintar el palito (madera intacta -> transición tostada -> carbón agrietado)
    coldCtx.clearRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);
    coldCtx.imageSmoothingEnabled = true;
    coldCtx.imageSmoothingQuality = 'high';

    const scorchHalf = traits.scorchWidth * 0.5;
    const woodLimit = shaftBurn > 0.005 ? Math.max(0.06, woodEnd - scorchHalf) : 1.05;
    const charStart = shaftBurn > 0.005 ? Math.min(0.96, woodEnd + scorchHalf) : 1.05;

    for (let i = 0; i < N; i++) {
      const p0 = spine[i];
      const p1 = spine[i + 1];
      const s = (p0.s + p1.s) * 0.5;
      const mx = (p0.x + p1.x) * 0.5;
      const my = (p0.y + p1.y) * 0.5;
      const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const halfH = (p0.halfH + p1.halfH) * 0.5;

      let srcX;
      if (s <= woodLimit) {
        const denom = Math.max(0.05, Math.min(1.0, woodLimit));
        const u = clamp(s / denom, 0, 1);
        srcX = 115 + traits.woodGrainShift + u * (364 - 115 - traits.woodGrainShift);
      } else if (s <= charStart) {
        const u = (s - woodLimit) / Math.max(0.02, charStart - woodLimit);
        srcX = lerp(364, 462, u);
      } else {
        const u = (s - charStart) / Math.max(0.05, 1 - charStart);
        srcX = lerp(462, 626, u);
      }

      const span = sampleSourceSpan(srcX);
      const srcY = span.top;
      const srcH = Math.max(8, span.bot - span.top);
      const sliceW = segLen + 2.4;

      coldCtx.save();
      coldCtx.translate(mx, my);
      coldCtx.rotate(p0.ang);
      if (i === 0 && Math.abs(traits.endBevel) > 0.4) {
        coldCtx.transform(1, 0, traits.endBevel * 0.04, 1, 0, 0);
      }
      coldCtx.drawImage(
        coldImg,
        srcX - 1.5,
        srcY,
        3.5,
        srcH,
        -sliceW * 0.5,
        -halfH,
        sliceW,
        halfH * 2
      );
      coldCtx.restore();
    }

    // 2. Cabeza: fósforo rojo carmesí intacto -> cabeza porosa carbonizada real
    if (headChar < 0.995) {
      paintFreshPhosphorusHead(coldCtx, tipNode, traits, 1 - headChar * 0.92);
    }
    if (headChar > 0.01) {
      coldCtx.save();
      coldCtx.globalAlpha = clamp(headChar * 1.15, 0, 1);
      coldCtx.translate(tipNode.x, tipNode.y);
      coldCtx.rotate(headAngle);
      coldCtx.scale(headSX, headSY * flipSignY);
      coldCtx.drawImage(cachedHeadCold, -HEAD_PIVOT_IN_BOX.x, -HEAD_PIVOT_IN_BOX.y);
      coldCtx.restore();
    }

    // 3. Matiz de madera y ceniza determinista sobre la silueta
    coldCtx.save();
    coldCtx.globalCompositeOperation = 'source-atop';

    const woodEndPt = spine[clamp(Math.round(clamp(woodEnd, 0.05, 1) * N), 1, N)];
    const startPt = spine[0];
    const woodGrad = coldCtx.createLinearGradient(startPt.x, startPt.y, woodEndPt.x, woodEndPt.y);
    if (traits.woodTint >= 0) {
      const a = traits.woodTint * 0.14;
      woodGrad.addColorStop(0, `rgba(178, 112, 54, ${a.toFixed(3)})`);
      woodGrad.addColorStop(0.85, `rgba(148, 86, 36, ${(a * 0.85).toFixed(3)})`);
      woodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    } else {
      const a = -traits.woodTint * 0.11;
      woodGrad.addColorStop(0, `rgba(218, 224, 232, ${a.toFixed(3)})`);
      woodGrad.addColorStop(0.85, `rgba(195, 200, 210, ${(a * 0.8).toFixed(3)})`);
      woodGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    }
    coldCtx.fillStyle = woodGrad;
    coldCtx.fillRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);

    if (shaftBurn > 0.12 && traits.ashAmount > 0.04) {
      const ashScale = clamp((shaftBurn - 0.12) / 0.45, 0, 1);
      for (let k = 0; k < traits.ashSpots.length; k++) {
        const spot = traits.ashSpots[k];
        const s = lerp(woodEnd + 0.06, 0.98, spot.u);
        if (s > 1) continue;
        const node = spine[clamp(Math.round(s * N), 0, N)];
        const nx = Math.sin(node.ang);
        const ny = -Math.cos(node.ang);
        const ax = node.x + nx * node.halfH * spot.normalFrac + spot.jx;
        const ay = node.y + ny * node.halfH * spot.normalFrac + spot.jy;
        const g = coldCtx.createRadialGradient(ax, ay, 0, ax, ay, spot.r);
        const alpha = traits.ashAmount * spot.alpha * ashScale;
        g.addColorStop(0, `rgba(175, 178, 184, ${alpha.toFixed(3)})`);
        g.addColorStop(1, 'rgba(175, 178, 184, 0)');
        coldCtx.fillStyle = g;
        coldCtx.beginPath();
        coldCtx.arc(ax, ay, spot.r, 0, Math.PI * 2);
        coldCtx.fill();
      }
    }
    coldCtx.restore();

    // Calcular centro de la cabeza y frente de combustión
    const headCenterX = tipNode.x + Math.cos(tipNode.ang) * 18 * traits.thicknessScale;
    const headCenterY = tipNode.y + Math.sin(tipNode.ang) * 18 * traits.thicknessScale;
    const burnFrontS = bp < 0.06 ? 1.0 : clamp(woodEnd + 0.035, 0.08, 0.98);
    const burnFrontNode = spine[clamp(Math.round(burnFrontS * N), 0, N)];
    const burnFrontX =
      bp < 0.06
        ? headCenterX
        : burnFrontNode.x + Math.sin(burnFrontNode.ang) * burnFrontNode.halfH * 0.45;
    const burnFrontY =
      bp < 0.06
        ? headCenterY - 4
        : burnFrontNode.y - Math.cos(burnFrontNode.ang) * burnFrontNode.halfH * 0.45;

    // 4. Pintar capa litCanvas (incandescencia real en la cabeza y frente de combustión)
    litCtx.clearRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);
    litCtx.drawImage(coldCanvas, 0, 0);

    if (bp > 0.002 || isBurning) {
      gCtx.clearRect(0, 0, GEN_CANVAS_W, GEN_CANVAS_H);

      // La cabeza conserva brasa solo mientras el frente sigue cerca; al avanzar por la madera, se enfría a carbón negro
      const headHeat =
        clamp(1 - (shaftBurn - 0.08) / 0.26, 0, 1) * clamp(headChar * 1.4, 0.25, 1.0);
      if (headHeat > 0.03) {
        gCtx.save();
        gCtx.translate(tipNode.x, tipNode.y);
        gCtx.rotate(headAngle);
        gCtx.scale(headSX, headSY * flipSignY);
        gCtx.globalAlpha = clamp(0.85 * traits.emberIntensity * headHeat, 0, 1);
        gCtx.drawImage(cachedHeadGlow, -HEAD_PIVOT_IN_BOX.x, -HEAD_PIVOT_IN_BOX.y);
        gCtx.restore();

        // Micro-poros incandescentes sobre la cabeza
        const headRadius = 21 * traits.thicknessScale;
        for (let i = 0; i < traits.embers.length; i++) {
          const e = traits.embers[i];
          const dist = e.distFrac * headRadius;
          const px = headCenterX + Math.cos(e.a) * dist * 1.08;
          const py = headCenterY + Math.sin(e.a) * dist * 0.82;
          const rad = e.rad * traits.thicknessScale;
          const str = e.strength * traits.emberIntensity * headHeat;

          const grad = gCtx.createRadialGradient(px, py, 0, px, py, rad);
          grad.addColorStop(0, `rgba(255, 182, 96, ${(str * 0.72).toFixed(3)})`);
          grad.addColorStop(0.38, `rgba(242, 86, 26, ${(str * 0.78).toFixed(3)})`);
          grad.addColorStop(0.75, `rgba(176, 36, 8, ${(str * 0.34).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(120, 18, 0, 0)');
          gCtx.fillStyle = grad;
          gCtx.beginPath();
          gCtx.arc(px, py, rad, 0, Math.PI * 2);
          gCtx.fill();
        }
      }

      // Anillo de brasa viva justo en el frente de combustión (donde se une madera y carbón)
      if (shaftBurn > 0.02) {
        const frontRadius = (isBurning ? 26 : 19) * traits.thicknessScale;
        const frontStrength = isBurning ? 0.98 : 0.88;
        const fg = gCtx.createRadialGradient(
          burnFrontNode.x,
          burnFrontNode.y,
          0,
          burnFrontNode.x,
          burnFrontNode.y,
          frontRadius
        );
        fg.addColorStop(0, `rgba(255, 205, 112, ${(frontStrength * 0.88).toFixed(3)})`);
        fg.addColorStop(0.35, `rgba(244, 96, 26, ${(frontStrength * 0.82).toFixed(3)})`);
        fg.addColorStop(0.72, `rgba(176, 34, 8, ${(frontStrength * 0.42).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(110, 16, 0, 0)');
        gCtx.fillStyle = fg;
        gCtx.beginPath();
        gCtx.arc(burnFrontNode.x, burnFrontNode.y, frontRadius, 0, Math.PI * 2);
        gCtx.fill();
      }

      litCtx.save();
      litCtx.globalCompositeOperation = 'source-atop';
      litCtx.drawImage(glowLayer, 0, 0);
      litCtx.globalCompositeOperation = 'lighter';
      litCtx.globalAlpha = isBurning ? 0.42 : 0.3;
      litCtx.drawImage(glowLayer, 0, 0);
      litCtx.restore();
    }

    // 5. Geometría física y puntos de referencia (anclados al mismo CoM fijo)
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const expand = (x, y) => {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    };

    for (let i = 0; i <= N; i += 4) {
      const p = spine[i];
      const nx = -Math.sin(p.ang);
      const ny = Math.cos(p.ang);
      expand(p.x + nx * p.halfH, p.y + ny * p.halfH);
      expand(p.x - nx * p.halfH, p.y - ny * p.halfH);
    }
    const headMargin = 28 * traits.thicknessScale;
    expand(headCenterX + headMargin, headCenterY - headMargin * 0.72);
    expand(headCenterX + headMargin, headCenterY + headMargin * 0.72);

    const hullRaw = [];
    const sampleIdxs = [0, Math.round(N * clamp(woodEnd, 0.15, 0.85)), Math.round(N * 0.7), N];
    for (const idx of sampleIdxs) {
      const p = spine[clamp(idx, 0, N)];
      const nx = -Math.sin(p.ang);
      const ny = Math.cos(p.ang);
      hullRaw.push({ x: p.x + nx * p.halfH, y: p.y + ny * p.halfH });
      hullRaw.push({ x: p.x - nx * p.halfH, y: p.y - ny * p.halfH });
    }
    hullRaw.push(
      { x: headCenterX + headMargin * 0.88, y: headCenterY },
      { x: headCenterX, y: headCenterY - headMargin * 0.62 },
      { x: headCenterX, y: Math.min(GEN_FLOOR_Y, headCenterY + headMargin * 0.62) }
    );

    const hullPoints = hullRaw.map((p) => ({
      x: p.x - fixedComX,
      y: p.y - fixedComY,
    }));

    // El punto de emisión de humo/llama sigue el frente activo (en la cabeza al inicio, y en el borde de brasa conforme se consume)
    const tipX = shaftBurn > 0.12 ? burnFrontX : headCenterX;
    const tipY = shaftBurn > 0.12 ? burnFrontY : headCenterY - 8 * traits.thicknessScale;

    return {
      burnProgress: bp,
      shaftBurn,
      woodEnd,
      geometry: {
        width: GEN_CANVAS_W,
        height: GEN_CANVAS_H,
        comX: fixedComX,
        comY: fixedComY,
        floorY: GEN_FLOOR_Y,
        tipX,
        tipY,
        headX: headCenterX,
        headY: headCenterY,
        burnFrontX,
        burnFrontY,
        woodStartX: spine[0].x,
        woodEndX: spine[N].x,
        stickLeftX: minX,
        stickRightX: maxX,
        stickTopY: minY,
        stickBotY: Math.max(maxY, GEN_FLOOR_Y),
        hullPoints,
      },
    };
  }

  return {
    traits,
    render,
  };
}
