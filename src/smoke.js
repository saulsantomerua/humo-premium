// ============================================================================
// Humo Premium® — Simulación de Fluidos Navier-Stokes 2D con Advección MacCormack
// Diseñado específicamente para replicar el humo real de una cerilla apagada:
// - Advección MacCormack de 2º orden (con clamping min/max incondicionalmente estable)
//   que elimina la difusión numérica y mantiene filamentos finos y nítidos a baja velocidad
// - Perfil de emisión hueco / doble pared (como el humo que rodea una cerilla real)
// - Sombreado óptico de velo sedoso translúcido con cáusticas de borde (|∇d|)
// - Interacción fluida incompresible real con ratón y pantalla táctil
// ============================================================================

const baseVertexShader = /* glsl */ `
  precision highp float;

  attribute vec2 aPosition;
  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform vec2 texelSize;

  void main () {
    vUv = aPosition * 0.5 + 0.5;
    vL = vUv - vec2(texelSize.x, 0.0);
    vR = vUv + vec2(texelSize.x, 0.0);
    vT = vUv + vec2(0.0, texelSize.y);
    vB = vUv - vec2(0.0, texelSize.y);
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

const clearShader = /* glsl */ `
  precision mediump float;
  precision mediump sampler2D;

  varying highp vec2 vUv;
  uniform sampler2D uTexture;
  uniform float value;

  void main () {
    gl_FragColor = value * texture2D(uTexture, vUv);
  }
`;

const splatShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  uniform sampler2D uTarget;
  uniform float aspectRatio;
  uniform vec3 color;
  uniform vec2 point;
  uniform float radius;
  uniform float hollow; // 0.0 = gaussiana sólida (velocidad), >0 = perfil hueco/doble pared (velo de humo)

  void main () {
    vec2 p = vUv - point.xy;
    p.x *= aspectRatio;
    float d2 = dot(p, p);
    float gauss = exp(-d2 / radius);

    // Perfil de velo hueco: bordes ligeramente más densos y centro translúcido
    // como el humo laminar real que envuelve la punta de una cerilla
    float ring = exp(-pow(sqrt(d2) - sqrt(radius) * 0.82, 2.0) / (radius * 0.24));
    float shape = mix(gauss, gauss * 0.36 + ring * 0.78, hollow);

    vec3 base = texture2D(uTarget, vUv).xyz;
    gl_FragColor = vec4(base + shape * color, 1.0);
  }
`;

const advectionShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uSource;
  uniform vec2 texelSize;
  uniform vec2 dyeTexelSize;
  uniform float dt;
  uniform float dissipation;

  vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
    vec2 st = uv / tsize - 0.5;
    vec2 iuv = floor(st);
    vec2 fuv = fract(st);

    vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
    vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
    vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
    vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);

    return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
  }

  void main () {
    #ifdef MANUAL_FILTERING
      vec2 vel = bilerp(uVelocity, vUv, texelSize).xy;
      vec2 coord = vUv - dt * vel * texelSize;
      vec4 result = bilerp(uSource, coord, dyeTexelSize);
    #else
      vec2 vel = texture2D(uVelocity, vUv).xy;
      vec2 coord = vUv - dt * vel * texelSize;
      vec4 result = texture2D(uSource, coord);
    #endif

    // Borde limpio fuera de pantalla
    if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {
      result = vec4(0.0);
    }

    float decay = 1.0 + dissipation * dt;
    gl_FragColor = result / decay;
  }
`;

// Paso de corrección MacCormack (2º orden) con clamping min/max en los 4 vecinos:
// reduce ~10x el emborronado numérico manteniendo estabilidad incondicional
const macCormackShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uPhiN;
  uniform sampler2D uPhiHat;
  uniform sampler2D uPhiBack;
  uniform vec2 velTexelSize;
  uniform vec2 srcTexelSize;
  uniform float dt;
  uniform float dissipation;

  void main () {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec2 coord = vUv - dt * vel * velTexelSize;

    if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec4 phiHat  = texture2D(uPhiHat, vUv);
    vec4 phiN    = texture2D(uPhiN, vUv);
    vec4 phiBack = texture2D(uPhiBack, vUv);

    // Corrección de error MacCormack
    vec4 corrected = phiHat + 0.5 * (phiN - phiBack);

    // Clamping local entre el mínimo y máximo de los 4 texels origen
    vec2 st = coord / srcTexelSize - 0.5;
    vec2 iuv = floor(st);
    vec4 a = texture2D(uPhiN, (iuv + vec2(0.5, 0.5)) * srcTexelSize);
    vec4 b = texture2D(uPhiN, (iuv + vec2(1.5, 0.5)) * srcTexelSize);
    vec4 c = texture2D(uPhiN, (iuv + vec2(0.5, 1.5)) * srcTexelSize);
    vec4 d = texture2D(uPhiN, (iuv + vec2(1.5, 1.5)) * srcTexelSize);

    vec4 minVal = min(min(a, b), min(c, d));
    vec4 maxVal = max(max(a, b), max(c, d));

    vec4 clamped = clamp(corrected, minVal, maxVal);
    float decay = 1.0 + dissipation * dt;
    gl_FragColor = max(clamped, 0.0) / decay;
  }
`;

// Fuerzas físicas suaves: empuje térmico lento + brisa casi imperceptible de aire en calma
const forcesShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  uniform sampler2D uVelocity;
  uniform sampler2D uDye;
  uniform float dt;
  uniform float buoyancy;
  uniform float uTime;
  uniform float uEmitterY;
  uniform float uAspect;
  uniform float uHorizScale;
  uniform vec2 uNoiseSeed;
  uniform float uRoomDraft;
  uniform float uTurbStrength;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.58;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.02;
      a *= 0.45;
    }
    return v;
  }

  vec2 curlNoise(vec2 p) {
    float e = 0.03;
    float n1 = fbm(p + vec2(0.0, e));
    float n2 = fbm(p - vec2(0.0, e));
    float n3 = fbm(p + vec2(e, 0.0));
    float n4 = fbm(p - vec2(e, 0.0));
    return vec2((n1 - n2) / (2.0 * e), -(n3 - n4) / (2.0 * e));
  }

  void main () {
    vec2 vel = texture2D(uVelocity, vUv).xy;
    vec3 dye = texture2D(uDye, vUv).rgb;
    float density = max(dye.r, max(dye.g, dye.b));

    // Empuje térmico muy suave y constante (aire en reposo, sin efecto chorro)
    float presence = smoothstep(0.004, 0.07, density);
    float lift = pow(max(density, 0.0), 0.62);
    vel.y += (presence * 5.2 + lift * buoyancy) * dt;

    // Transición laminar -> turbulenta con semilla aleatoria y corrientes no periódicas
    float heightAbove = max(0.0, vUv.y - uEmitterY);
    float turbMask = smoothstep(0.04, 0.34, heightAbove);

    vec2 p1 = vec2(vUv.x * uAspect, vUv.y) * 1.25 + uNoiseSeed - vec2(uTime * 0.019, uTime * 0.052);
    vec2 p2 = vec2(vUv.x * uAspect, vUv.y) * 2.15 - uNoiseSeed * 0.63 + vec2(uTime * 0.027, -uTime * 0.038);
    vec2 airCurl = curlNoise(p1) * 0.72 + curlNoise(p2) * 0.28;

    // Brisa orgánica no repetitiva presente en toda la habitación (rompe la simetría de medusa al arrancar)
    float roomDrift = uRoomDraft + sin(uTime * 0.13 + uNoiseSeed.x + vUv.y * 2.3) * 1.3;

    float weight = 0.35 + 0.65 * presence;
    vec2 force = vec2(
      (airCurl.x * 8.2 * uTurbStrength + roomDrift) * uHorizScale,
      clamp(airCurl.y * 2.1 * uTurbStrength, -2.5, 3.0)
    );
    vel += force * turbMask * weight * dt;

    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

const divergenceShader = /* glsl */ `
  precision mediump float;
  precision mediump sampler2D;

  varying highp vec2 vUv;
  varying highp vec2 vL;
  varying highp vec2 vR;
  varying highp vec2 vT;
  varying highp vec2 vB;
  uniform sampler2D uVelocity;

  void main () {
    float L = texture2D(uVelocity, vL).x;
    float R = texture2D(uVelocity, vR).x;
    float T = texture2D(uVelocity, vT).y;
    float B = texture2D(uVelocity, vB).y;

    vec2 C = texture2D(uVelocity, vUv).xy;
    if (vL.x < 0.0) { L = -C.x; }
    if (vR.x > 1.0) { R = -C.x; }
    // Salida abierta arriba para que el humo escape sin aplastarse
    if (vT.y > 1.0) { T = C.y; }
    if (vB.y < 0.0) { B = -C.y; }

    float div = 0.5 * (R - L + T - B);
    gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
  }
`;

const curlShader = /* glsl */ `
  precision mediump float;
  precision mediump sampler2D;

  varying highp vec2 vUv;
  varying highp vec2 vL;
  varying highp vec2 vR;
  varying highp vec2 vT;
  varying highp vec2 vB;
  uniform sampler2D uVelocity;

  void main () {
    float L = texture2D(uVelocity, vL).y;
    float R = texture2D(uVelocity, vR).y;
    float T = texture2D(uVelocity, vT).x;
    float B = texture2D(uVelocity, vB).x;
    float vorticity = R - L - T + B;
    gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
  }
`;

const vorticityShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;
  uniform sampler2D uVelocity;
  uniform sampler2D uCurl;
  uniform float curl;
  uniform float dt;
  uniform float uEmitterY;

  void main () {
    float L = texture2D(uCurl, vL).x;
    float R = texture2D(uCurl, vR).x;
    float T = texture2D(uCurl, vT).x;
    float B = texture2D(uCurl, vB).x;
    float C = texture2D(uCurl, vUv).x;

    vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(L) - abs(R));
    force /= length(force) + 0.0001;
    force *= curl * C;
    force.y *= -1.0;

    // Reducimos vorticidad en el tramo laminar inferior para evitar zigzags bruscos
    // y favorecer rizos amplios y sedosos más arriba
    float heightMask = smoothstep(0.14, 0.38, max(0.0, vUv.y - uEmitterY));

    vec2 vel = texture2D(uVelocity, vUv).xy;
    vel += force * heightMask * dt;
    vel = clamp(vel, -600.0, 600.0);
    gl_FragColor = vec4(vel, 0.0, 1.0);
  }
`;

const pressureShader = /* glsl */ `
  precision mediump float;
  precision mediump sampler2D;

  varying highp vec2 vUv;
  varying highp vec2 vL;
  varying highp vec2 vR;
  varying highp vec2 vT;
  varying highp vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uDivergence;

  void main () {
    float L = texture2D(uPressure, vL).x;
    float R = texture2D(uPressure, vR).x;
    float T = texture2D(uPressure, vT).x;
    float B = texture2D(uPressure, vB).x;
    float divergence = texture2D(uDivergence, vUv).x;
    float pressure = (L + R + B + T - divergence) * 0.25;
    gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
  }
`;

const gradientSubtractShader = /* glsl */ `
  precision mediump float;
  precision mediump sampler2D;

  varying highp vec2 vUv;
  varying highp vec2 vL;
  varying highp vec2 vR;
  varying highp vec2 vT;
  varying highp vec2 vB;
  uniform sampler2D uPressure;
  uniform sampler2D uVelocity;

  void main () {
    float L = texture2D(uPressure, vL).x;
    float R = texture2D(uPressure, vR).x;
    float T = texture2D(uPressure, vT).x;
    float B = texture2D(uPressure, vB).x;
    vec2 velocity = texture2D(uVelocity, vUv).xy;
    velocity.xy -= vec2(R - L, T - B);
    gl_FragColor = vec4(velocity, 0.0, 1.0);
  }
`;

// Renderizado óptico de velo sedoso de cerilla (calibrado con fotos y video_humo.mp4):
// - Interior translúcido muy suave (organza gaseosa, nunca pasta opaca)
// - Cáusticas de pliegue / bordes sedosos luminosos derivados del gradiente |∇d|
// - Dispersión Rayleigh sutil (gris plata frío en velos tenues -> marfil claro en pliegues)
const displayShader = /* glsl */ `
  precision highp float;
  precision highp sampler2D;

  varying vec2 vUv;
  varying vec2 vL;
  varying vec2 vR;
  varying vec2 vT;
  varying vec2 vB;

  uniform sampler2D uTexture;
  uniform vec2 uEmitterPos;
  uniform float uEmberGlow;
  uniform float uAspect;
  uniform float uTime;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main () {
    // Muestreo suavizado en cruz para eliminar cualquier escalonado subpíxel en hebras muy finas
    float dC = texture2D(uTexture, vUv).r;
    float dL = texture2D(uTexture, vL).r;
    float dR = texture2D(uTexture, vR).r;
    float dT = texture2D(uTexture, vT).r;
    float dB = texture2D(uTexture, vB).r;
    float d  = (dC * 2.4 + dL + dR + dT + dB) / 6.4;

    // 1. Cuerpo gaseoso translúcido y etéreo (interior suave del velo)
    float body = 1.0 - exp(-d * 1.18);
    body = pow(max(body, 0.0), 0.86);

    // 2. Brillo óptico de pliegue / borde (efecto tela de seda translúcida real):
    //    donde la lámina de humo se curva o pliega, |∇d| resalta la arista sedosa
    float grad = length(vec2(dR - dL, dT - dB));
    float silkEdge = pow(clamp(grad * 2.6, 0.0, 1.0), 0.88) * smoothstep(0.010, 0.16, d);

    // Combinación física: velo interior suave + aristas sedosas limpias sin escalonado
    float lum = body * 0.62 + silkEdge * 0.42;
    lum = 1.0 - exp(-lum * 1.20);

    // Paleta real de video_humo.mp4 y fotos macro:
    // Velos finos en gris-azulado tenue (Rayleigh) -> pliegues sedosos en plata/marfil
    vec3 sheerCool = vec3(0.60, 0.67, 0.77);
    vec3 silkIvory = vec3(0.93, 0.94, 0.95);
    vec3 smokeColor = mix(sheerCool, silkIvory, smoothstep(0.14, 0.62, lum));

    // Reflejo cálido imperceptible solo en los primeros milímetros sobre los poros de la brasa
    vec2 toEmber = vUv - uEmitterPos;
    toEmber.x *= uAspect;
    float distEmber = length(toEmber);
    float emberBounce = exp(-distEmber * 44.0) * uEmberGlow;
    smokeColor = mix(smokeColor, vec3(0.96, 0.56, 0.28), emberBounce * 0.32);

    // Desvanecimiento muy suave en los bordes superiores y laterales
    float topFade = smoothstep(1.0, 0.76, vUv.y);
    float sideFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float alpha = clamp(lum * topFade * sideFade, 0.0, 0.92);

    if (alpha < 0.0005) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // Dithering imperceptible para degradados limpios sobre negro absoluto
    float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 19.0) - 0.5) / 255.0;
    vec3 outRgb = max(smokeColor * alpha + grain, 0.0);

    // Premultiplied Alpha sobre el fondo negro y la cerilla
    gl_FragColor = vec4(outRgb, alpha);
  }
`;

function compileShader(gl, type, source, keywords = []) {
  const prefix = keywords.map((k) => `#define ${k}\n`).join('');
  const shader = gl.createShader(type);
  gl.shaderSource(shader, prefix + source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${info}`);
  }
  return shader;
}

class Program {
  constructor(gl, vertexShader, fragmentShader) {
    this.gl = gl;
    this.program = gl.createProgram();
    gl.attachShader(this.program, vertexShader);
    gl.attachShader(this.program, fragmentShader);
    gl.bindAttribLocation(this.program, 0, 'aPosition');
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(this.program)}`);
    }
    this.uniforms = {};
    const count = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(this.program, i).name;
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
  }

  bind() {
    this.gl.useProgram(this.program);
  }
}

export class MatchSmoke {
  constructor(canvas, { startLit = true } = {}) {
    this.canvas = canvas;
    this.isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    this.config = {
      SIM_RESOLUTION: this.isMobile ? 160 : 256,
      DYE_RESOLUTION: this.isMobile ? 640 : 1024,
      DENSITY_DISSIPATION: 0.042,
      EXTINGUISHED_DISSIPATION: 0.70,
      VELOCITY_DISSIPATION: 0.24,
      PRESSURE: 0.85,
      PRESSURE_ITERATIONS: 28,
      CURL: 8.5,
      BUOYANCY: 12.2,
    };

    this.emitterPos = { x: 0.5, y: 0.1 };
    this.prevEmitterPos = null;
    this.isLit = Boolean(startLit);
    this.emissionLevel = 0.0;
    this.emberGlow = this.isLit ? 1.0 : 0.0;
    this.time = Math.random() * 60.0;
    this.extinguishElapsed = 0;

    // Estado estocástico del aire de la habitación (único en cada carga y no repetitivo)
    this.initAmbientAir();

    const { gl, ext } = this.getWebGLContext(canvas);
    this.gl = gl;
    this.ext = ext;

    if (!ext.supportLinearFiltering) {
      this.config.DYE_RESOLUTION = 512;
    }

    this.initQuad();
    this.initPrograms();
    this.resize();
    this.initFramebuffers();
  }

  getWebGLContext(canvas) {
    const params = {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    };

    let gl = canvas.getContext('webgl2', params);
    const isWebGL2 = Boolean(gl);
    if (!isWebGL2) {
      gl =
        canvas.getContext('webgl', params) ||
        canvas.getContext('experimental-webgl', params);
    }

    if (!gl) {
      throw new Error('WebGL no disponible en este navegador.');
    }

    let halfFloat;
    let supportLinearFiltering;
    if (isWebGL2) {
      gl.getExtension('EXT_color_buffer_float');
      gl.getExtension('EXT_color_buffer_half_float');
      // En WebGL2 HALF_FLOAT soporta filtrado lineal de forma nativa
      supportLinearFiltering = true;
    } else {
      halfFloat = gl.getExtension('OES_texture_half_float');
      supportLinearFiltering = Boolean(
        gl.getExtension('OES_texture_half_float_linear')
      );
    }

    gl.clearColor(0.0, 0.0, 0.0, 0.0);

    const halfFloatTexType = isWebGL2
      ? gl.HALF_FLOAT
      : halfFloat
        ? halfFloat.HALF_FLOAT_OES
        : gl.UNSIGNED_BYTE;

    let formatRGBA;
    let formatRG;
    let formatR;

    if (isWebGL2) {
      formatRGBA = this.getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, halfFloatTexType);
      formatRG = this.getSupportedFormat(gl, gl.RG16F, gl.RG, halfFloatTexType);
      formatR = this.getSupportedFormat(gl, gl.R16F, gl.RED, halfFloatTexType);
    } else {
      formatRGBA = this.getSupportedFormat(gl, gl.RGBA, gl.RGBA, halfFloatTexType);
      formatRG = formatRGBA;
      formatR = formatRGBA;
    }

    return {
      gl,
      ext: {
        formatRGBA,
        formatRG,
        formatR,
        halfFloatTexType,
        supportLinearFiltering,
      },
    };
  }

  getSupportedFormat(gl, internalFormat, format, type) {
    if (!this.supportRenderTextureFormat(gl, internalFormat, format, type)) {
      switch (internalFormat) {
        case gl.R16F:
          return this.getSupportedFormat(gl, gl.RG16F, gl.RG, type);
        case gl.RG16F:
          return this.getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, type);
        default:
          return { internalFormat: gl.RGBA, format: gl.RGBA };
      }
    }
    return { internalFormat, format };
  }

  supportRenderTextureFormat(gl, internalFormat, format, type) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0
    );

    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(texture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return status === gl.FRAMEBUFFER_COMPLETE;
  }

  initQuad() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]),
      gl.STATIC_DRAW
    );
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array([0, 1, 2, 0, 2, 3]),
      gl.STATIC_DRAW
    );
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
  }

  blit(target) {
    const gl = this.gl;
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clear(gl.COLOR_BUFFER_BIT);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  initPrograms() {
    const gl = this.gl;
    const baseVS = compileShader(gl, gl.VERTEX_SHADER, baseVertexShader);
    const advKeywords = this.ext.supportLinearFiltering ? [] : ['MANUAL_FILTERING'];

    this.clearProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, clearShader));
    this.splatProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, splatShader));
    this.advectionProgram = new Program(
      gl,
      baseVS,
      compileShader(gl, gl.FRAGMENT_SHADER, advectionShader, advKeywords)
    );
    this.macCormackProgram = new Program(
      gl,
      baseVS,
      compileShader(gl, gl.FRAGMENT_SHADER, macCormackShader)
    );
    this.forcesProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, forcesShader));
    this.divergenceProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, divergenceShader));
    this.curlProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, curlShader));
    this.vorticityProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, vorticityShader));
    this.pressureProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, pressureShader));
    this.gradientSubtractProgram = new Program(
      gl,
      baseVS,
      compileShader(gl, gl.FRAGMENT_SHADER, gradientSubtractShader)
    );
    this.displayProgram = new Program(gl, baseVS, compileShader(gl, gl.FRAGMENT_SHADER, displayShader));
  }

  getResolution(resolution) {
    const gl = this.gl;
    let aspectRatio = gl.drawingBufferWidth / Math.max(1, gl.drawingBufferHeight);
    if (aspectRatio < 1) aspectRatio = 1.0 / aspectRatio;

    const min = Math.round(resolution);
    const max = Math.round(resolution * aspectRatio);

    if (gl.drawingBufferWidth > gl.drawingBufferHeight) {
      return { width: max, height: min };
    }
    return { width: min, height: max };
  }

  createFBO(w, h, internalFormat, format, type, filtering) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtering);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtering);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0
    );
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);

    return {
      texture,
      fbo,
      width: w,
      height: h,
      texelSizeX: 1.0 / w,
      texelSizeY: 1.0 / h,
      attach(id) {
        gl.activeTexture(gl.TEXTURE0 + id);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        return id;
      },
    };
  }

  createDoubleFBO(w, h, internalFormat, format, type, filtering) {
    let fbo1 = this.createFBO(w, h, internalFormat, format, type, filtering);
    let fbo2 = this.createFBO(w, h, internalFormat, format, type, filtering);

    return {
      width: w,
      height: h,
      texelSizeX: fbo1.texelSizeX,
      texelSizeY: fbo1.texelSizeY,
      get read() {
        return fbo1;
      },
      set read(v) {
        fbo1 = v;
      },
      get write() {
        return fbo2;
      },
      set write(v) {
        fbo2 = v;
      },
      swap() {
        const tmp = fbo1;
        fbo1 = fbo2;
        fbo2 = tmp;
      },
    };
  }

  initFramebuffers() {
    const gl = this.gl;
    const simRes = this.getResolution(this.config.SIM_RESOLUTION);
    const dyeRes = this.getResolution(this.config.DYE_RESOLUTION);

    const texType = this.ext.halfFloatTexType;
    const rg = this.ext.formatRG;
    const r = this.ext.formatR;
    const filtering = this.ext.supportLinearFiltering ? gl.LINEAR : gl.NEAREST;

    gl.disable(gl.BLEND);

    // Densidad escalar de humo (R16F) + 2 buffers auxiliares para MacCormack
    this.dye = this.createDoubleFBO(
      dyeRes.width,
      dyeRes.height,
      r.internalFormat,
      r.format,
      texType,
      filtering
    );
    this.dyeHat = this.createFBO(
      dyeRes.width,
      dyeRes.height,
      r.internalFormat,
      r.format,
      texType,
      filtering
    );
    this.dyeBack = this.createFBO(
      dyeRes.width,
      dyeRes.height,
      r.internalFormat,
      r.format,
      texType,
      filtering
    );

    this.velocity = this.createDoubleFBO(
      simRes.width,
      simRes.height,
      rg.internalFormat,
      rg.format,
      texType,
      filtering
    );
    this.divergence = this.createFBO(
      simRes.width,
      simRes.height,
      r.internalFormat,
      r.format,
      texType,
      gl.NEAREST
    );
    this.curl = this.createFBO(
      simRes.width,
      simRes.height,
      r.internalFormat,
      r.format,
      texType,
      gl.NEAREST
    );
    this.pressure = this.createDoubleFBO(
      simRes.width,
      simRes.height,
      r.internalFormat,
      r.format,
      texType,
      gl.NEAREST
    );
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      if (this.dye) {
        this.initFramebuffers();
      }
      return true;
    }
    return false;
  }

  setEmitterPosition(nx, ny, { snap = false } = {}) {
    this.emitterPos.x = nx;
    this.emitterPos.y = ny;
    if (snap || !this.prevEmitterPos) {
      this.prevEmitterPos = { x: nx, y: ny };
    }
  }

  initAmbientAir() {
    this.noiseSeed = {
      x: Math.random() * 400 - 200,
      y: Math.random() * 400 - 200,
    };
    this.phases = [
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2,
    ];
    this.air = {
      draft: (Math.random() - 0.5) * 3.8,
      targetDraft: (Math.random() - 0.5) * 4.2,
      turb: 0.85 + Math.random() * 0.45,
      targetTurb: 0.75 + Math.random() * 0.6,
      buoyancyMod: 0.92 + Math.random() * 0.18,
      targetBuoyancyMod: 0.9 + Math.random() * 0.22,
      // Ligera inclinación asimétrica aleatoria en los primeros segundos para evitar el frente simétrico en "medusa"
      startupSkew: (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 4.5),
      nextShiftIn: 2.0 + Math.random() * 3.5,
      nextEddyIn: 3.0 + Math.random() * 4.2,
    };
  }

  // Pre-siembra únicamente el aire invisible (velocidad, 0% humo):
  // En una cerilla real, la columna de aire caliente YA está ascendiendo antes de que
  // aparezca el humo visible. Al pre-establecer esa convección asimétrica sin humo,
  // las primeras volutas suben fluidas dentro de la corriente y nunca chocan contra
  // aire quieto ni forman una "medusa" simétrica.
  seedRoomAir() {
    if (!this.velocity) return;
    const savedLit = this.isLit;
    const savedEmission = this.emissionLevel;
    this.isLit = false;
    this.emissionLevel = 0.0;

    // 1. Corrientes ambientales asimétricas repartidas por la habitación
    for (let i = 0; i < 4; i++) {
      const rx = 0.2 + Math.random() * 0.6;
      const ry = 0.08 + i * 0.20 + Math.random() * 0.10;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const fx = dir * (14 + Math.random() * 20);
      const fy = 8 + Math.random() * 14;
      this.splat(rx, ry, fx, fy, 0, 0.025, 0.0);
    }

    // 2. Avanzamos 36 pasos inyectando SOLO velocidad ascendente (0% humo) desde la cerilla
    //    para establecer la columna térmica invisible previa + sus curvas aleatorias
    const dt = 0.03;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const radiusScale = Math.min(1.0, Math.pow(aspect, 0.45));
    const baseRadius = 0.000038 * radiusScale * radiusScale;

    for (let i = 0; i < 36; i++) {
      const ph = this.phases;
      const sway =
        (Math.sin(this.time * 0.25 + ph[0]) * 3.5 +
          Math.cos(this.time * 0.14 + ph[2]) * 2.5 +
          this.air.draft * 0.8 +
          this.air.startupSkew) *
        dt;
      const vy = (76.0 * this.air.buoyancyMod) * dt;
      this.splat(this.emitterPos.x, this.emitterPos.y + 0.002, sway, vy, 0, baseRadius, 0.0);
      this.step(dt);
    }

    this.isLit = savedLit;
    this.emissionLevel = savedEmission;
    this.extinguishElapsed = 0;
  }

  updateAmbientAir(dt) {
    const a = this.air;

    // Cambios lentos e impredecibles de brisa y calma en la habitación
    a.nextShiftIn -= dt;
    if (a.nextShiftIn <= 0) {
      a.nextShiftIn = 2.4 + Math.random() * 4.2;
      // 30% de probabilidad de momento de aire casi totalmente quieto (hilo muy recto y alto)
      if (Math.random() < 0.3) {
        a.targetDraft = (Math.random() - 0.5) * 0.7;
        a.targetTurb = 0.52 + Math.random() * 0.25;
      } else {
        a.targetDraft = (Math.random() - 0.5) * 4.8;
        a.targetTurb = 0.8 + Math.random() * 0.7;
      }
      a.targetBuoyancyMod = 0.86 + Math.random() * 0.28;
    }

    const ease = Math.min(1, dt * 0.42);
    a.draft += (a.targetDraft - a.draft) * ease;
    a.turb += (a.targetTurb - a.turb) * ease;
    a.buoyancyMod += (a.targetBuoyancyMod - a.buoyancyMod) * ease;
    if (this.isLit) {
      a.startupSkew *= Math.exp(-0.55 * dt);
    }

    // Micro-remolino ambiental ocasional en la zona media-alta (corriente invisible)
    a.nextEddyIn -= dt;
    if (a.nextEddyIn <= 0 && this.isLit) {
      a.nextEddyIn = 4.2 + Math.random() * 5.2;
      const ex = this.emitterPos.x + (Math.random() - 0.5) * 0.22;
      const ey = this.emitterPos.y + 0.18 + Math.random() * 0.38;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const fx = dir * (6 + Math.random() * 11);
      const fy = (Math.random() - 0.35) * 6;
      this.splat(ex, ey, fx, fy, 0, 0.0022, 0.0);
    }
  }

  injectThermalDraft(dt) {
    if (!this.velocity) return;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const radiusScale = Math.min(1.0, Math.pow(aspect, 0.45));
    const baseRadius = 0.000038 * radiusScale * radiusScale;
    const ph = this.phases;
    const sway =
      (Math.sin(this.time * 0.25 + ph[0]) * 3.5 +
        Math.cos(this.time * 0.14 + ph[2]) * 2.5 +
        this.air.draft * 0.8 +
        this.air.startupSkew) *
      dt;
    const vy = 76.0 * this.air.buoyancyMod * dt;
    this.splat(this.emitterPos.x, this.emitterPos.y + 0.002, sway, vy, 0, baseRadius, 0.0);
  }

  startSmoking() {
    this.isLit = true;
    this.emissionLevel = 0.0;
    this.extinguishElapsed = 0;
    this.prevEmitterPos = { x: this.emitterPos.x, y: this.emitterPos.y };

    // Suave asimetría ambiental justo antes del primer hilo visible
    const dir = this.air.startupSkew >= 0 ? 1 : -1;
    this.splat(
      this.emitterPos.x + dir * 0.03,
      this.emitterPos.y + 0.14,
      dir * (10 + Math.random() * 12),
      10 + Math.random() * 8,
      0,
      0.018,
      0.0
    );
  }

  resetForDrop() {
    this.isLit = false;
    this.emissionLevel = 0.0;
    this.emberGlow = 0.0;
    this.extinguishElapsed = 0;
    this.prevEmitterPos = { x: this.emitterPos.x, y: this.emitterPos.y };
    this.initAmbientAir();
  }

  extinguish() {
    if (!this.isLit) return;
    this.isLit = false;
    this.extinguishElapsed = 0;
  }

  reignite() {
    this.isLit = true;
    this.extinguishElapsed = 0;
    this.initAmbientAir();
    this.seedRoomAir();
  }

  splat(x, y, dx, dy, dyeAmount, radius = 0.00012, hollow = 0.0) {
    const gl = this.gl;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);

    this.splatProgram.bind();
    gl.uniform1f(this.splatProgram.uniforms.aspectRatio, aspect);
    gl.uniform2f(this.splatProgram.uniforms.point, x, y);

    if (dx !== 0 || dy !== 0) {
      gl.uniform1i(this.splatProgram.uniforms.uTarget, this.velocity.read.attach(0));
      gl.uniform3f(this.splatProgram.uniforms.color, dx, dy, 0.0);
      gl.uniform1f(this.splatProgram.uniforms.radius, radius * 2.2);
      gl.uniform1f(this.splatProgram.uniforms.hollow, 0.0);
      this.blit(this.velocity.write);
      this.velocity.swap();
    }

    if (dyeAmount > 0) {
      gl.uniform1i(this.splatProgram.uniforms.uTarget, this.dye.read.attach(0));
      gl.uniform3f(this.splatProgram.uniforms.color, dyeAmount, 0.0, 0.0);
      gl.uniform1f(this.splatProgram.uniforms.radius, radius);
      gl.uniform1f(this.splatProgram.uniforms.hollow, hollow);
      this.blit(this.dye.write);
      this.dye.swap();
    }
  }

  splatInteraction(x, y, dx, dy) {
    // Interacción aerodinámica real: pasar el dedo o ratón genera remolinos incompresibles
    const forceX = Math.max(-160, Math.min(160, dx * this.velocity.width * 16));
    const forceY = Math.max(-160, Math.min(160, dy * this.velocity.height * 16));
    this.splat(x, y, forceX, forceY, 0, 0.00055, 0.0);
  }

  emitContinuousSmoke(dt) {
    const target = this.isLit ? 1.0 : 0.0;
    // Arranque suave para no empujar un frente impulsivo simétrico ("efecto medusa")
    const rate = this.isLit ? 0.95 : 1.5;
    this.emissionLevel += (target - this.emissionLevel) * Math.min(1, dt * rate);

    const glowRate = this.isLit ? 1.8 : 1.2;
    this.emberGlow += (target - this.emberGlow) * Math.min(1, dt * glowRate);

    if (!this.prevEmitterPos) {
      this.prevEmitterPos = { x: this.emitterPos.x, y: this.emitterPos.y };
    }

    if (this.emissionLevel < 0.004) {
      this.prevEmitterPos.x = this.emitterPos.x;
      this.prevEmitterPos.y = this.emitterPos.y;
      return;
    }

    const t = this.time;
    const ph = this.phases;
    const scale = dt * this.emissionLevel;
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    // Radio proporcional para mantener el mismo hilo finísimo en móvil y escritorio
    const radiusScale = Math.min(1.0, Math.pow(aspect, 0.45));

    // Oscilación no periódica con fases aleatorias + leve inclinación inicial asimétrica
    const gentleSway =
      (Math.sin(t * 0.23 + ph[0]) * 2.8 +
        Math.sin(t * 0.57 + ph[1]) * 1.7 +
        Math.cos(t * 0.11 + ph[2]) * 1.9 +
        this.air.draft * 0.5 +
        this.air.startupSkew) *
      scale;

    // Velocidad inicial progresiva (sin golpe vertical brusco al arrancar)
    const smoothStart = 0.55 + 0.45 * this.emissionLevel;
    const vy =
      (74.0 * this.air.buoyancyMod * smoothStart +
        Math.sin(t * 0.43 + ph[3]) * 7.5 +
        Math.cos(t * 0.19 + ph[0]) * 4.5) *
      scale;
    const wanderX =
      (Math.sin(t * 0.51 + ph[1]) * 0.00038 +
        Math.cos(t * 0.27 + ph[2]) * 0.00028) /
      Math.max(0.5, aspect);

    // Emisión en perfil de velo hueco (hollow = 0.82) muy fino sobre la punta de la cerilla
    const dyeAmount = 2.4 * scale;
    const baseRadius = 0.000030 * radiusScale * radiusScale;

    const moveX = this.emitterPos.x - this.prevEmitterPos.x;
    const moveY = this.emitterPos.y - this.prevEmitterPos.y;
    const moveDist = Math.hypot(moveX * aspect, moveY);

    if (moveDist < 0.0004) {
      this.splat(
        this.emitterPos.x + wanderX,
        this.emitterPos.y + 0.002,
        gentleSway,
        vy,
        dyeAmount,
        baseRadius,
        0.82
      );
    } else {
      // Sub-pasos interpolados cuando la cerilla se mueve para trazar una estela sedosa continua
      const steps = Math.max(2, Math.min(22, Math.ceil(moveDist / 0.0032)));
      const speedBoost = 1.0 + Math.min(2.6, moveDist * 26.0);
      const stepDye = (dyeAmount * speedBoost) / steps;
      const wakeX = Math.max(-70, Math.min(70, moveX * this.velocity.width * 3.8));
      const wakeY = Math.max(-70, Math.min(70, moveY * this.velocity.height * 3.8));
      const stepVx = (gentleSway + wakeX) / steps;
      const stepVy = (vy + wakeY) / steps;
      const trailRadius = baseRadius * 1.08;

      for (let i = 1; i <= steps; i++) {
        const frac = i / steps;
        const sx = this.prevEmitterPos.x + moveX * frac + wanderX;
        const sy = this.prevEmitterPos.y + moveY * frac + 0.002;
        this.splat(sx, sy, stepVx, stepVy, stepDye, trailRadius, 0.82);
      }
    }

    this.prevEmitterPos.x = this.emitterPos.x;
    this.prevEmitterPos.y = this.emitterPos.y;
  }

  step(dt) {
    const gl = this.gl;
    this.time += dt;
    if (!this.isLit) {
      this.extinguishElapsed += dt;
    }

    gl.disable(gl.BLEND);
    this.updateAmbientAir(dt);
    this.emitContinuousSmoke(dt);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const horizScale = Math.min(1.0, Math.pow(aspect, 0.35));

    // 1. Curl (vorticidad)
    this.curlProgram.bind();
    gl.uniform2f(
      this.curlProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform1i(this.curlProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    this.blit(this.curl);

    // 2. Vorticity confinement (suave arriba, apagado junto a la cerilla)
    this.vorticityProgram.bind();
    gl.uniform2f(
      this.vorticityProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform1i(this.vorticityProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(this.vorticityProgram.uniforms.uCurl, this.curl.attach(1));
    gl.uniform1f(this.vorticityProgram.uniforms.curl, this.config.CURL);
    gl.uniform1f(this.vorticityProgram.uniforms.dt, dt);
    gl.uniform1f(this.vorticityProgram.uniforms.uEmitterY, this.emitterPos.y);
    this.blit(this.velocity.write);
    this.velocity.swap();

    // 3. Empuje térmico lento + corrientes aleatorias de aire en reposo
    this.forcesProgram.bind();
    gl.uniform1i(this.forcesProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(this.forcesProgram.uniforms.uDye, this.dye.read.attach(1));
    gl.uniform1f(this.forcesProgram.uniforms.dt, dt);
    gl.uniform1f(
      this.forcesProgram.uniforms.buoyancy,
      this.config.BUOYANCY * this.air.buoyancyMod
    );
    gl.uniform1f(this.forcesProgram.uniforms.uTime, this.time);
    gl.uniform1f(this.forcesProgram.uniforms.uEmitterY, this.emitterPos.y);
    gl.uniform1f(this.forcesProgram.uniforms.uAspect, aspect);
    gl.uniform1f(this.forcesProgram.uniforms.uHorizScale, horizScale);
    gl.uniform2f(
      this.forcesProgram.uniforms.uNoiseSeed,
      this.noiseSeed.x,
      this.noiseSeed.y
    );
    gl.uniform1f(this.forcesProgram.uniforms.uRoomDraft, this.air.draft);
    gl.uniform1f(this.forcesProgram.uniforms.uTurbStrength, this.air.turb);
    this.blit(this.velocity.write);
    this.velocity.swap();

    // 4. Divergencia
    this.divergenceProgram.bind();
    gl.uniform2f(
      this.divergenceProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform1i(this.divergenceProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    this.blit(this.divergence);

    // 5. Decaimiento de presión
    this.clearProgram.bind();
    gl.uniform1i(this.clearProgram.uniforms.uTexture, this.pressure.read.attach(0));
    gl.uniform1f(this.clearProgram.uniforms.value, this.config.PRESSURE);
    this.blit(this.pressure.write);
    this.pressure.swap();

    // 6. Iteraciones de Jacobi para presión
    this.pressureProgram.bind();
    gl.uniform2f(
      this.pressureProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform1i(this.pressureProgram.uniforms.uDivergence, this.divergence.attach(0));
    for (let i = 0; i < this.config.PRESSURE_ITERATIONS; i++) {
      gl.uniform1i(this.pressureProgram.uniforms.uPressure, this.pressure.read.attach(1));
      this.blit(this.pressure.write);
      this.pressure.swap();
    }

    // 7. Proyección incompresible (sustracción del gradiente)
    this.gradientSubtractProgram.bind();
    gl.uniform2f(
      this.gradientSubtractProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform1i(this.gradientSubtractProgram.uniforms.uPressure, this.pressure.read.attach(0));
    gl.uniform1i(this.gradientSubtractProgram.uniforms.uVelocity, this.velocity.read.attach(1));
    this.blit(this.velocity.write);
    this.velocity.swap();

    // 8. Advección de velocidad
    this.advectionProgram.bind();
    gl.uniform2f(
      this.advectionProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    if (!this.ext.supportLinearFiltering) {
      gl.uniform2f(
        this.advectionProgram.uniforms.dyeTexelSize,
        this.velocity.texelSizeX,
        this.velocity.texelSizeY
      );
    }
    const velId = this.velocity.read.attach(0);
    gl.uniform1i(this.advectionProgram.uniforms.uVelocity, velId);
    gl.uniform1i(this.advectionProgram.uniforms.uSource, velId);
    gl.uniform1f(this.advectionProgram.uniforms.dt, dt);
    gl.uniform1f(
      this.advectionProgram.uniforms.dissipation,
      this.config.VELOCITY_DISSIPATION
    );
    this.blit(this.velocity.write);
    this.velocity.swap();

    // 9. Advección MacCormack de 2º orden para la densidad del humo (filamentos nítidos sin emborronado)
    const fadeFactor = this.isLit ? 0 : Math.min(1, this.extinguishElapsed / 2.4);
    const dissipation =
      this.config.DENSITY_DISSIPATION +
      (this.config.EXTINGUISHED_DISSIPATION - this.config.DENSITY_DISSIPATION) *
        fadeFactor;

    // 9a. Forward step: dyeHat = Advect(dye, +dt)
    this.advectionProgram.bind();
    gl.uniform2f(
      this.advectionProgram.uniforms.texelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    if (!this.ext.supportLinearFiltering) {
      gl.uniform2f(
        this.advectionProgram.uniforms.dyeTexelSize,
        this.dye.texelSizeX,
        this.dye.texelSizeY
      );
    }
    gl.uniform1i(this.advectionProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(this.advectionProgram.uniforms.uSource, this.dye.read.attach(1));
    gl.uniform1f(this.advectionProgram.uniforms.dt, dt);
    gl.uniform1f(this.advectionProgram.uniforms.dissipation, 0.0);
    this.blit(this.dyeHat);

    // 9b. Backward step: dyeBack = Advect(dyeHat, -dt)
    gl.uniform1i(this.advectionProgram.uniforms.uSource, this.dyeHat.attach(1));
    gl.uniform1f(this.advectionProgram.uniforms.dt, -dt);
    this.blit(this.dyeBack);

    // 9c. Corrección MacCormack + clamping min/max + disipación
    this.macCormackProgram.bind();
    gl.uniform2f(
      this.macCormackProgram.uniforms.velTexelSize,
      this.velocity.texelSizeX,
      this.velocity.texelSizeY
    );
    gl.uniform2f(
      this.macCormackProgram.uniforms.srcTexelSize,
      this.dye.texelSizeX,
      this.dye.texelSizeY
    );
    gl.uniform1i(this.macCormackProgram.uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(this.macCormackProgram.uniforms.uPhiN, this.dye.read.attach(1));
    gl.uniform1i(this.macCormackProgram.uniforms.uPhiHat, this.dyeHat.attach(2));
    gl.uniform1i(this.macCormackProgram.uniforms.uPhiBack, this.dyeBack.attach(3));
    gl.uniform1f(this.macCormackProgram.uniforms.dt, dt);
    gl.uniform1f(this.macCormackProgram.uniforms.dissipation, dissipation);
    this.blit(this.dye.write);
    this.dye.swap();
  }

  render() {
    const gl = this.gl;
    gl.disable(gl.BLEND);

    this.displayProgram.bind();
    gl.uniform2f(
      this.displayProgram.uniforms.texelSize,
      this.dye.texelSizeX * 1.45,
      this.dye.texelSizeY * 1.45
    );
    gl.uniform1i(this.displayProgram.uniforms.uTexture, this.dye.read.attach(0));
    gl.uniform2f(
      this.displayProgram.uniforms.uEmitterPos,
      this.emitterPos.x,
      this.emitterPos.y
    );
    gl.uniform1f(this.displayProgram.uniforms.uEmberGlow, this.emberGlow);
    gl.uniform1f(
      this.displayProgram.uniforms.uAspect,
      this.canvas.width / Math.max(1, this.canvas.height)
    );
    gl.uniform1f(this.displayProgram.uniforms.uTime, this.time);

    this.blit(null);
  }

  prewarm(seconds = 10.0) {
    const dt = 0.025;
    const steps = Math.floor(seconds / dt);
    for (let i = 0; i < steps; i++) {
      this.step(dt);
    }
  }
}
