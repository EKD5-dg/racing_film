// Procedural Forza-style coastal chase scene. All assets generated in code.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDetailedCar } from './car_detail.js';
import { createFx } from './fx.js';
import { createTrackProps } from './track_props.js';
import { createAudioSystem } from './audio.js';

// ------------------------------------------------------------------ utilities
const W = 1920, H = 1080;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
function fbm2(x, y, oct = 4) {
  let v = 0, a = 0.5, fx = x, fy = y;
  for (let i = 0; i < oct; i++) { v += a * vnoise(fx, fy); fx = fx * 2.03 + 17.3; fy = fy * 2.03 + 9.1; a *= 0.5; }
  return v;
}
function catmull1(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function sampleCurve(arr, per) {
  // arr: array of numbers, returns smooth upsample with clamped ends
  const out = [];
  for (let i = 0; i < arr.length - 1; i++) {
    const p0 = arr[Math.max(0, i - 1)], p1 = arr[i], p2 = arr[i + 1], p3 = arr[Math.min(arr.length - 1, i + 2)];
    for (let k = 0; k < per; k++) out.push(catmull1(p0, p1, p2, p3, k / per));
  }
  out.push(arr[arr.length - 1]);
  return out;
}

// ------------------------------------------------------------------ renderer
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.68;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.insertBefore(renderer.domElement, stage.firstChild);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd9c0a0, 0.0005);

const camera = new THREE.PerspectiveCamera(44, W / H, 0.3, 20000);
camera.position.set(0, 2.30, 9.4);

// ------------------------------------------------------------------ sky
const SUN_DIR = new THREE.Vector3(-0.40, 0.145, -0.90).normalize();

// Procedural 5-octave fbm noise atlas (pure code, generated once at startup).
// Replaces the per-pixel 200-hash fbm in the sky fragment shader with 2 texture lookups (same spectrum & range).
// One 1024x1024 RGBA texture tiled over 32 noise units: R/G/B/A = periodic value-noise octaves with cell size 1, 0.5, 0.25, 0.125;
// octave 4 (cell 1/16) is sampled from A at 2x frequency.
function makeFbmNoiseTexture() {
  const S = 1024, CELLS = [32, 64, 128, 256];
  const data = new Uint8Array(S * S * 4);
  const rnd = mulberry32(20261216);
  for (let ch = 0; ch < 4; ch++) {
    const C = CELLS[ch];
    const lat = new Float32Array(C * C);
    for (let i = 0; i < C * C; i++) lat[i] = rnd();
    for (let y = 0; y < S; y++) {
      const gy = y / S * C, iy = Math.floor(gy), fy = gy - iy, sy = fy * fy * (3 - 2 * fy);
      const y0 = (iy % C) * C, y1 = ((iy + 1) % C) * C;
      for (let x = 0; x < S; x++) {
        const gx = x / S * C, ix = Math.floor(gx), fx = gx - ix, sx = fx * fx * (3 - 2 * fx);
        const x0 = ix % C, x1 = (ix + 1) % C;
        const a = lat[y0 + x0], b = lat[y0 + x1], c = lat[y1 + x0], d = lat[y1 + x1];
        const top = a + (b - a) * sx, bot = c + (d - c) * sx;
        data[(y * S + x) * 4 + ch] = Math.round((top + (bot - top) * sy) * 255);
      }
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
const fbmNoiseTex = makeFbmNoiseTexture();

const skyUniforms = {
  uSunDir: { value: SUN_DIR },
  uTime: { value: 0 },
  uEnv: { value: 0 },
  uNoise: { value: fbmNoiseTex },
};

const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: skyUniforms,
  vertexShader: `
    varying vec3 vWorld;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    #include <common>
    varying vec3 vWorld;
    uniform vec3 uSunDir;
    uniform float uTime;
    uniform float uEnv;
    uniform sampler2D uNoise;

    // texture-baked 5-octave fbm (weights 0.5, 0.25, 0.125, 0.0625, 0.03125 — same spectrum / range as the hash version)
    float fbm(vec2 p){
      vec2 u = p * (1.0 / 32.0);
      vec4 n = texture2D(uNoise, u);
      return dot(n, vec4(0.5, 0.25, 0.125, 0.0625)) + 0.03125 * texture2D(uNoise, u * 2.0).a;
    }

    void main(){
      vec3 dir = normalize(vWorld - cameraPosition);
      float h = dir.y;
      vec3 sunDir = normalize(uSunDir);

      // ---- base sky gradient: golden sunset low, deep blue-grey high
      vec3 skyLow  = vec3(1.06, 0.48, 0.14);
      vec3 skyMid  = vec3(0.46, 0.34, 0.52);
      vec3 skyHigh = vec3(0.030, 0.085, 0.230);
      vec3 sky = mix(skyLow, skyMid, smoothstep(0.0, 0.085, h));
      sky = mix(sky, skyHigh, smoothstep(0.055, 0.27, h));

      float s = max(dot(dir, sunDir), 0.0);
      sky += vec3(1.00, 0.38, 0.07) * pow(s, 5.0) * 0.50;
      sky += vec3(1.00, 0.64, 0.24) * pow(s, 26.0) * 1.05;
      sky += vec3(2.10, 1.18, 0.55) * pow(s, 240.0) * 3.6;
      sky += vec3(2.40, 1.55, 0.90) * pow(s, 2600.0) * 6.4;

      // ---- cloudscape: two procedural decks (cumulus banks + high altocumulus puffs), sunset-lit
      vec2 p = dir.xz / (max(h, 0.0) + 0.22) * 1.15;
      float farFade = smoothstep(0.006, 0.060, h);
      p += vec2(uTime * 0.006, uTime * 0.0026);

      // large-scale domain warp bends the cloud banks
      vec2 w = vec2(fbm(p * 0.30 + vec2(3.7, 1.9)), fbm(p * 0.30 + vec2(9.1, 4.4)));
      vec2 q = p + (w - 0.5) * 2.2;

      // low deck: broad cumulus banks with billowy erosion (medium + fine octaves)
      float cb = fbm(q * 0.50);
      float cm = fbm(q * 2.05 + vec2(7.0, uTime * 0.004));
      float cf = fbm(q * 6.2 + vec2(uTime * 0.008, 2.0));
      float d = cb + (cm - 0.48) * 0.30 + (cf - 0.48) * 0.115;
      float covBig = smoothstep(0.505, 0.565, d);

      // high deck: small crisp altocumulus puffs scattered between the banks
      vec2 p2 = p * 2.2 + vec2(11.0, 5.0) + vec2(uTime * 0.003, 0.0);
      float d2 = fbm(p2) + (fbm(p2 * 2.8 + 4.0) - 0.48) * 0.34;
      float covSmall = smoothstep(0.560, 0.615, d2) * 0.85;
      float cov = max(covBig, covSmall) * farFade;
      cov *= mix(0.60, 1.0, smoothstep(0.010, 0.11, h));

      // sun-aware shading: compare density toward the sun in cloud-plane space (self-shadowing)
      vec2 sund = normalize(sunDir.xz + vec2(1e-4, 0.0));
      float cbS = fbm((q + sund * 0.45) * 0.50);
      float cmS = fbm((q + sund * 0.45) * 2.05 + vec2(7.0, uTime * 0.004));
      float dS = cbS + (cmS - 0.48) * 0.30;
      float thickness = clamp((d - 0.47) * 3.2, 0.0, 1.0);
      float edge = 1.0 - smoothstep(0.50, 0.66, d);
      float sunLit = clamp(0.36 + edge * 0.62 - thickness * 0.42 + (d - dS) * 11.0 + (cf - 0.5) * 0.55, 0.0, 1.0);
      sunLit *= mix(0.58, 1.0, smoothstep(0.0, 0.32, h));
      vec3 cShadow = vec3(0.185, 0.165, 0.255);
      vec3 cMid    = vec3(0.760, 0.500, 0.470);
      vec3 cLit    = vec3(1.95, 1.12, 0.60);
      vec3 cloud = mix(cShadow, cMid, smoothstep(0.0, 0.45, sunLit));
      cloud = mix(cloud, cLit, smoothstep(0.38, 1.0, sunLit));
      float lowGlow = smoothstep(0.18, 0.0, h);
      cloud += vec3(1.00, 0.48, 0.16) * lowGlow * (0.20 + 0.35 * (1.0 - thickness));
      float rim = pow(clamp(1.0 - (d - 0.50) * 2.6, 0.0, 1.0), 2.2) * pow(s, 3.0);
      cloud += vec3(1.00, 0.55, 0.20) * rim * 1.35;

      vec3 puffCol = mix(vec3(0.34, 0.30, 0.42), vec3(1.35, 0.86, 0.66), clamp(0.35 + (d2 - 0.52) * 4.0 + pow(s, 2.0) * 0.5, 0.0, 1.0));
      puffCol += vec3(1.00, 0.62, 0.30) * pow(s, 6.0) * 0.8;
      vec3 cloudCol = mix(puffCol, cloud, smoothstep(0.0, 0.5, covBig));
      float cloudA = max(covBig, covSmall * (1.0 - covBig));
      cloudCol = mix(vec3(1.02, 0.68, 0.36), cloudCol, smoothstep(0.0, 0.09, h) * 0.65 + 0.35);
      cloudA *= farFade * mix(0.72, 1.0, smoothstep(0.012, 0.10, h));
      vec3 col = mix(sky, cloudCol, cloudA);

      // ---- thin cirrus streaks high up
      float dc = fbm(p * 0.28 + vec2(4.0, uTime * 0.006));
      col = mix(col, vec3(1.10, 0.80, 0.62), smoothstep(0.58, 0.82, dc) * 0.13 * (1.0 - cloudA));

      // ---- sun rays (screen-space streaks around the sun direction)
      vec3 sunDirN = normalize(uSunDir);
      vec3 sRight = normalize(cross(sunDirN, vec3(0.0, 1.0, 0.0)));
      vec3 sUp = cross(sRight, sunDirN);
      vec2 sp = vec2(dot(dir, sRight), dot(dir, sUp));
      float sr = length(sp);
      float sa = atan(sp.y, sp.x);
      float rayPattern = 0.55 + 0.45 * sin(sa * 37.0 + 2.4 * sin(sa * 11.0) + uTime * 0.15);
      float rays = pow(max(0.0, 1.0 - sr * 2.0), 3.0) * pow(rayPattern, 9.0);
      col += vec3(1.00, 0.72, 0.40) * rays * 0.50 * (1.0 - cov * 0.9);

      // ---- horizon haze
      col = mix(vec3(1.02, 0.70, 0.40), col, smoothstep(-0.012, 0.046, h));

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMat);
sky.frustumCulled = false;
sky.renderOrder = 1000;   // draw after opaque geometry: the depth test then skips sky pixels hidden behind hills / road / cars
scene.add(sky);

// environment map from the sky
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const skyEnv = sky.clone();
skyEnv.material = skyMat;
envScene.add(skyEnv);
const envRT = pmrem.fromScene(envScene, 0, 1, 20000);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.95;

// CC0 HDRI (PolyHaven "Belfast Sunset, pure sky", 2K) replaces the procedural sky dome + env map once
// loaded: real sunset clouds as the visible sky and real reflections on paint / glass / guardrail.
// The HDRI is rotated around Y so its sun azimuth lines up with the game's SUN_DIR (light + lens flare).
// If it fails to load, the procedural sky + env above stay in use.
new RGBELoader().load('./assets/env/belfast_sunset_puresky_2k.hdr', (hdr) => {
  try {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    let rotY = 0;
    try {
      const img = hdr.image, data = img.data, w = img.width, h = img.height;
      let maxL = -1, mx = 0;
      for (let y = 0; y < h; y += 2) {
        for (let x = 0; x < w; x += 2) {
          const i = (y * w + x) * 4;
          const L = data[i] * 0.9 + data[i + 1] * 0.6 + data[i + 2] * 0.35;
          if (L > maxL) { maxL = L; mx = x; }
        }
      }
      const theta = ((mx + 0.5) / w - 0.5) * Math.PI * 2;    // equirect u -> azimuth
      const hx = Math.cos(theta), hz = Math.sin(theta);
      rotY = Math.atan2(SUN_DIR.x, SUN_DIR.z) - Math.atan2(hx, hz);
    } catch (e) { rotY = 0; }
    const rt = pmrem.fromEquirectangular(hdr);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.55;
    scene.background = hdr;
    scene.backgroundIntensity = 0.42;
    scene.backgroundRotation = new THREE.Euler(0, rotY, 0);
    scene.environmentRotation = new THREE.Euler(0, rotY, 0);
    sky.visible = false;          // the procedural sky dome is no longer drawn
    envRT.dispose();
  } catch (err) { /* keep procedural sky + env */ }
});

// ------------------------------------------------------------------ lights
const sun = new THREE.DirectionalLight(0xffd2a2, 2.7);
sun.position.copy(SUN_DIR).multiplyScalar(500);
scene.add(sun);
const hemi = new THREE.HemisphereLight(0x9ab8dd, 0x6a5a3c, 0.8);
scene.add(hemi);

// ------------------------------------------------------------------ Mt. Akina course
// Downhill pass layouts defined by a curvature profile kappa(s) (s = metres from the start line):
// bends integrate heading into world position: forward = (sin th, -cos th); gameplay uses z = -s.
// Several classic passes share the same builder and every world subsystem derives its geometry from
// COURSE_LEN / AK, so ?track=<id> swaps the whole mountain at load. Story mode always runs on Akina.
const _QS = new URLSearchParams(location.search);
const _bend = (s, e, p, k) => ({ s, e, p, k });
const _hairpins = (start, step, count, R, e, first) => {
  const K = 1 / R, P = Math.PI * R - e, out = [];
  for (let i = 0; i < count; i++) out.push({ s: start + i * step, e, p: P, k: (i % 2 ? -first : first) * K });
  return out;
};
function autoGates(len) {
  const fr = [0.09, 0.21, 0.34, 0.48, 0.62, 0.76, 0.9];
  return {
    gateZ: fr.map((f) => -Math.round((len * f) / 10) * 10),
    gateLabels: ['CHECKPOINT 1', 'CHECKPOINT 2', 'CHECKPOINT 3', 'CHECKPOINT 4', 'CHECKPOINT 5', 'CHECKPOINT 6', 'CHECKPOINT 7'],
  };
}
const _akinaPre = [
  _bend(70, 45, 55, 0.0048), _bend(230, 45, 60, -0.0052),
  _bend(400, 40, 50, 0.0060), _bend(545, 36, 48, -0.0062), _bend(650, 30, 22, 0.0052),
];
{
  // Akina's right-entry bend is sized so the S-sweeps + entry total a clean 90 deg.
  let preTurn = 0;
  for (const b of _akinaPre) preTurn += b.k * (b.p + b.e);
  _akinaPre.push(_bend(715, 14, 26, (Math.PI / 2 - preTurn) / 40));
}
const TRACK_DEFS = {
  akina: {
    id: 'akina', name: '秋名山', en: 'MT. AKINA', kicker: 'AKINA DOWNHILL', pageTitle: 'Mt. Akina — 秋名山下山赛',
    len: 5000,
    bends: [
      ..._akinaPre,
      ..._hairpins(890, 194.832, 5, 20, 12, -1),
      // upper-pass traverse: the real Akina keeps descending after the five hairpins through sweepers
      _bend(1980, 40, 120, 0.0025), _bend(2200, 40, 100, -0.0030),
      _bend(2400, 30, 70, -0.0045), _bend(2560, 30, 110, 0.0045),
      _bend(2760, 40, 120, 0.0035), _bend(2980, 36, 90, -0.0050),
      _bend(3180, 30, 70, -0.0055), _bend(3340, 30, 110, 0.0050),
      _bend(3540, 26, 60, 0.0060), _bend(3690, 26, 90, -0.0060),
      _bend(3870, 30, 80, -0.0045), _bend(4020, 30, 110, 0.0045),
      _bend(4220, 24, 70, 0.0055), _bend(4370, 24, 60, -0.0070),
      _bend(4510, 30, 90, -0.0045), _bend(4680, 30, 80, 0.0050),
      _bend(4790, 22, 40, 0.0060), _bend(4860, 10, 16.7, 1 / 17),   // gutter corner R~17
    ],
    grade: { runIn: [600, 760], runOut: [4750, 4900] },
    gateZ: [-300, -700, -880, -1500, -2400, -3400, -4400],
    gateLabels: ['CHECKPOINT 1', 'CHECKPOINT 2', 'HAIRPIN ZONE', 'HAIRPIN 4', 'CHECKPOINT 3', 'CHECKPOINT 4', 'CHECKPOINT 5'],
    bestKey: 'akina_best_5k',
    blurb: '五连发卡弯 · 上段连续弯 · 沟渠弯',
  },
  akagi: {
    id: 'akagi', name: '赤城山', en: 'MT. AKAGI', kicker: 'AKAGI DOWNHILL', pageTitle: 'Mt. Akagi — 赤城山下山赛',
    len: 4150,
    bends: [
      _bend(160, 60, 110, 0.0032), _bend(400, 55, 110, -0.0034), _bend(640, 70, 150, 0.0028),
      _bend(960, 40, 80, -0.0046), _bend(1160, 36, 70, 0.0054), _bend(1330, 14, 26, 0.0060),
      ..._hairpins(1440, 194, 4, 20, 12, 1),
      _bend(2300, 60, 130, -0.0030), _bend(2560, 60, 140, 0.0030),
      _bend(2800, 50, 120, -0.0036), _bend(3030, 50, 120, 0.0040),
      _bend(3260, 46, 100, -0.0044), _bend(3470, 40, 90, 0.0054),
      _bend(3660, 30, 70, -0.0064), _bend(3810, 28, 64, 0.0072),
      _bend(3960, 14, 24, -0.0075),
    ],
    grade: { runIn: [500, 660], runOut: [3880, 4020] },
    bestKey: 'akina_best_akagi_4k',
    blurb: '高速长弯 + 四连发卡 · 红风下山线',
  },
  myogi: {
    id: 'myogi', name: '妙义山', en: 'MT. MYOGI', kicker: 'MYOGI DOWNHILL', pageTitle: 'Mt. Myogi — 妙义山下山赛',
    len: 2950,
    bends: [
      _bend(60, 14, 28, 0.0160), _bend(160, 14, 26, -0.0160), _bend(260, 12, 26, 0.0165),
      ..._hairpins(360, 186, 6, 18, 10, -1),
      _bend(1520, 14, 44, 0.0100), _bend(1640, 14, 40, -0.0110),
      _bend(1760, 14, 40, 0.0115), _bend(1880, 14, 40, -0.0115),
      _bend(2000, 16, 50, 0.0100), _bend(2160, 16, 52, -0.0095),
      _bend(2320, 16, 54, 0.0090), _bend(2480, 14, 40, -0.0130),
      _bend(2600, 14, 28, 0.0140), _bend(2700, 12, 24, -0.0150),
    ],
    grade: { runIn: [360, 500], runOut: [2700, 2850] },
    bestKey: 'akina_best_myogi_3k',
    blurb: '短而紧 · 六连发卡 + 技术 S 弯',
  },
  irohazaka: {
    id: 'irohazaka', name: '伊吕波坂', en: 'IROHAZAKA', kicker: 'IROHAZAKA DOWNHILL', pageTitle: 'Irohazaka — 伊吕波坂下山赛',
    len: 4420,
    bends: [
      _bend(90, 24, 60, 0.0045), _bend(260, 24, 56, -0.0048), _bend(430, 18, 40, 0.0060),
      ..._hairpins(560, 184, 6, 19, 11, -1),
      _bend(1760, 44, 110, -0.0038), _bend(2020, 44, 100, 0.0040), _bend(2260, 32, 70, -0.0050),
      ..._hairpins(2400, 184, 6, 19, 11, 1),
      _bend(3580, 44, 110, 0.0036), _bend(3820, 44, 100, -0.0038),
      _bend(4040, 30, 60, 0.0048), _bend(4170, 24, 40, -0.0065),
    ],
    grade: { runIn: [520, 680], runOut: [4150, 4290] },
    bestKey: 'akina_best_irohazaka_4k',
    blurb: '两段六连发卡 · 22 弯连阵',
  },
};
for (const id of Object.keys(TRACK_DEFS)) {
  const def = TRACK_DEFS[id];
  if (id !== 'akina') Object.assign(def, autoGates(def.len));
}
const _reqTrack = _QS.get('track');
const TRACK_ID = (_reqTrack && _reqTrack !== 'akina' && TRACK_DEFS[_reqTrack] && _QS.get('story') !== '1') ? _reqTrack : 'akina';
const TRACK = TRACK_DEFS[TRACK_ID];
const COURSE_LEN = TRACK.len;      // start line -> finish line (m)
// 经典赛道自由计时的两句风味台词（不改判定、不加目标；剧情模式固定秋名山）
const TRACK_FLAVOR_MAP = {
  akagi: { introWho: '老周', introPortrait: './assets/story/portrait_laozhou.jpg', intro: '赤城的长弯更密，弯不急，心别急。', finishWho: '老周', finish: '到了。长弯没把你甩出去，算你有数。' },
  myogi: { introWho: '岚', introPortrait: './assets/story/portrait_lan.jpg', intro: '妙义？弯多路窄，别把刹车当摆设。', finishWho: '老周', finish: '短是短，弯没少吃。' },
  irohazaka: { introWho: '凯', introPortrait: './assets/story/portrait_kai.jpg', intro: '伊吕波坂，两段发卡。别在第二个弯就掉头。', finishWho: '老周', finish: '发卡跑完了。手还稳吗？' },
};
const TRACK_FLAVOR = TRACK_ID !== 'akina' ? (TRACK_FLAVOR_MAP[TRACK_ID] || null) : null;
const AK = (() => {
  const bends = TRACK.bends;
  const kappa = (s) => {
    let k = 0;
    for (let i = 0; i < bends.length; i++) {
      const b = bends[i], L = 2 * b.e + b.p, x = s - b.s;
      if (x <= 0 || x >= L) continue;
      const w = x < b.e ? x / b.e : (x < b.e + b.p ? 1 : (L - x) / b.e);
      k += b.k * w;
    }
    return k;
  };
  const S0 = -200, S1 = COURSE_LEN + 400, H = 0.25, N = Math.round((S1 - S0) / H);
  const xs = new Float64Array(N + 2), zs = new Float64Array(N + 2), ths = new Float64Array(N + 2), ys = new Float64Array(N + 2);
  const sstep = (a2, b2, x) => { const t = clamp((x - a2) / (b2 - a2), 0, 1); return t * t * (3 - 2 * t); };
  const ri = TRACK.grade.runIn, ro = TRACK.grade.runOut;
  let th = 0, x = 0, z = 0, y = 0;
  for (let i = 1; i <= N + 1; i++) {
    const sm = S0 + (i - 0.5) * H;
    th += kappa(sm) * H;
    x += Math.sin(th) * H; z -= Math.cos(th) * H;
    // real-pass grade: 3% run-in, 9% through the main descent, 6% run-off
    const w = sstep(ri[0], ri[1], sm) * (1 - sstep(ro[0], ro[1], sm));
    y -= (0.030 + 0.060 * w + 0.030 * sstep(ro[0], ro[1], sm)) * H;
    xs[i] = x; zs[i] = z; ths[i] = th; ys[i] = y;
  }
  const i0 = Math.round((0 - S0) / H); const ox = xs[i0], oz = zs[i0], oy = ys[i0];
  for (let i = 0; i <= N + 1; i++) { xs[i] -= ox; zs[i] -= oz; ys[i] -= oy; }
  const at = (a2, s) => {
    const f = clamp((s - S0) / H, 0, N - 0.0001); const i = Math.floor(f); const t = f - i;
    return a2[i] * (1 - t) + a2[i + 1] * t;
  };
  return {
    kappa, S0, S1, N, xs, zs, ths, ys,
    X: (s) => at(xs, s), Z: (s) => at(zs, s), Y: (s) => at(ys, s), TH: (s) => at(ths, s),
  };
})();
function roadX(z) { return AK.X(-z); }
function roadY(z) { return AK.Y(-z); }
const _fr = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, rx: 0, rz: 0, yaw: 0 };
function roadFrame(z) {
  const s = -z, e = 0.75;
  const x = AK.X(s), y = AK.Y(s), zz = AK.Z(s);
  let tx = AK.X(s + e) - AK.X(s - e), ty = (AK.Y(s + e) - AK.Y(s - e)) * 0.5, tz = AK.Z(s + e) - AK.Z(s - e);
  const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
  let rx = -tz, rz = tx;
  const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
  _fr.x = x; _fr.y = y; _fr.z = zz; _fr.tx = tx; _fr.ty = ty; _fr.tz = tz; _fr.rx = rx; _fr.rz = rz;
  _fr.yaw = Math.atan2(-tx, -tz);
  return _fr;
}

// ------------------------------------------------------------------ textures
function makeAsphaltTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#2c3036'; g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  const rnd = mulberry32(9182);
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 34;
    d[i] = clamp(d[i] + n, 0, 255); d[i + 1] = clamp(d[i + 1] + n, 0, 255); d[i + 2] = clamp(d[i + 2] + n * 1.05, 0, 255);
  }
  g.putImageData(img, 0, 0);
  // small aggregate specks
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * 512, y = rnd() * 512, r = rnd() * 1.6 + 0.3;
    const v = 70 + rnd() * 70;
    g.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.12 + rnd() * 0.2})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // faint longitudinal streaks
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 512;
    g.strokeStyle = `rgba(18,20,24,${0.05 + rnd() * 0.07})`;
    g.lineWidth = 2 + rnd() * 12;
    g.beginPath(); g.moveTo(x, -10); g.lineTo(x + (rnd() - 0.5) * 20, 522); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// grayscale height map for the road bump: aggregate grains, pitting and hairline cracks (linear, not sRGB)
function makeAsphaltBumpTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const img = g.createImageData(512, 512), d = img.data;
  const rnd = mulberry32(4711);
  for (let i = 0; i < d.length; i += 4) {
    const v = clamp(122 + (rnd() - 0.5) * 64, 0, 255);
    d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * 512, y = rnd() * 512, r = rnd() * 2.2 + 0.4;
    const v = rnd() < 0.5 ? 190 + rnd() * 60 : 36 + rnd() * 55;
    g.fillStyle = `rgba(${v},${v},${v},${0.35 + rnd() * 0.45})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  for (let i = 0; i < 16; i++) {
    let x = rnd() * 512, y = rnd() * 512;
    g.strokeStyle = 'rgba(30,30,30,0.75)'; g.lineWidth = 0.8 + rnd() * 1.2;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 16; k++) { x += (rnd() - 0.5) * 26; y += 8 + rnd() * 24; g.lineTo(x, y); }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeFrondTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 256);
  const rnd = mulberry32(771);
  const cx = 128;
  // central rib
  g.strokeStyle = '#5d6b32'; g.lineWidth = 9;
  g.beginPath(); g.moveTo(8, cx); g.quadraticCurveTo(250, cx - 6, 505, cx - 2); g.stroke();
  const leaf = (bx, by, len, ang, w, col) => {
    g.fillStyle = col;
    g.beginPath();
    const ex = bx + Math.cos(ang) * len, ey = by + Math.sin(ang) * len;
    const px = Math.cos(ang + Math.PI / 2) * w, py = Math.sin(ang + Math.PI / 2) * w;
    g.moveTo(bx, by);
    g.quadraticCurveTo((bx + ex) / 2 + px, (by + ey) / 2 + py, ex, ey);
    g.quadraticCurveTo((bx + ex) / 2 - px * 0.2, (by + ey) / 2 - py * 0.2, bx, by);
    g.fill();
  };
  for (let i = 0; i < 52; i++) {
    const t = i / 51;
    const bx = 18 + t * 474;
    const by = cx - 2 + Math.sin(t * 3.1) * 3;
    const len = (72 - 38 * t) * (0.85 + rnd() * 0.3);
    const shade = 46 + Math.floor(rnd() * 40);
    const gr = 78 + Math.floor(rnd() * 52);
    const col = `rgb(${shade},${gr},${26 + Math.floor(rnd() * 22)})`;
    leaf(bx, by, len, -Math.PI * 0.26 - rnd() * 0.10, 13, col);
    leaf(bx, by, len, Math.PI + Math.PI * 0.26 + rnd() * 0.10, 13, col);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeShadowTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 10, 128, 128, 126);
  grd.addColorStop(0, 'rgba(0,0,0,0.85)');
  grd.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 4, 128, 128, 126);
  grd.addColorStop(0, 'rgba(255,110,50,0.9)');
  grd.addColorStop(0.35, 'rgba(255,60,20,0.45)');
  grd.addColorStop(1, 'rgba(255,40,10,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function makeJetTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  const grd = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,236,205,0.9)');
  grd.addColorStop(0.40, 'rgba(255,150,70,0.55)');
  grd.addColorStop(0.68, 'rgba(255,95,30,0.18)');
  grd.addColorStop(1, 'rgba(255,70,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGrilleTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#07080a'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#252a30'; g.lineWidth = 1;
  for (let i = 0; i <= 128; i += 8) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeChevronTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 512, 512);
  g.strokeStyle = '#e0a81e';
  g.lineJoin = 'miter';
  g.lineWidth = 26;
  g.beginPath();
  // canvas top maps to plane +Y = forward along travel (-Z); apex must sit near the top
  // so the chevron points ahead (previous coordinates drew apex toward the camera = reversed)
  g.moveTo(42, 362);
  g.lineTo(256, 160);
  g.lineTo(470, 362);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeStripeTexture(a, b, n = 8) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = a; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = b; g.lineWidth = 12;
  for (let x = -96; x < 160; x += 26) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 64, 64); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const asphaltTex = makeAsphaltTexture();
const asphaltBumpTex = makeAsphaltBumpTexture();
const grilleTex = makeGrilleTexture();
const jetTex = makeJetTexture();
const frondTex = new THREE.CanvasTexture(makeFrondTexture().image);
frondTex.colorSpace = THREE.SRGBColorSpace;
const shadowTex = makeShadowTexture();
const glowTex = makeGlowTexture();

// ------------------------------------------------------------------ road + markings
const roadMat = new THREE.MeshStandardMaterial({
  map: asphaltTex, bumpMap: asphaltBumpTex, bumpScale: 0.6, color: 0x5e646d, roughness: 0.58, metalness: 0.06, envMapIntensity: 0.42,
});
// CC0 PBR asphalt (ambientCG "Asphalt 012", 1K JPG): base colour + normal + roughness maps, loaded async.
// The procedural canvas textures above stay as the immediate fallback until the PBR maps arrive.
{
  const L = new THREE.TextureLoader();
  const base = './assets/tex/asphalt012/Asphalt012_1K-JPG_';
  const prep = (t, srgb, aniso) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  L.load(base + 'Color.jpg', (t) => {
    prep(t, true, 8);
    roadMat.map = t; roadMat.color.setHex(0x5f646b); roadMat.needsUpdate = true;
  });
  L.load(base + 'NormalGL.jpg', (t) => {
    prep(t, false, 8);
    roadMat.normalMap = t; roadMat.normalScale.set(1.0, 1.0);
    roadMat.bumpMap = null; roadMat.needsUpdate = true;
  });
  L.load(base + 'Roughness.jpg', (t) => {
    prep(t, false, 4);
    roadMat.roughnessMap = t; roadMat.roughness = 1.0; roadMat.needsUpdate = true;
  });
}
const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x9a9c98, roughness: 0.98, metalness: 0.0 });
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.42, metalness: 0.0, emissive: 0x1a1a17, emissiveIntensity: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

function buildRibbon(z0, z1, step, offA, offB, yA, yB, mat, uvScale = 8) {
  const n = Math.max(2, Math.ceil(Math.abs(z1 - z0) / step) + 1);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < n; i++) {
    const z = lerp(z0, z1, i / (n - 1));
    const f = roadFrame(z);
    const xa = f.x + f.rx * offA, za = f.z + f.rz * offA;
    const xb = f.x + f.rx * offB, zb = f.z + f.rz * offB;
    pos.push(xa, f.y + yA, za, xb, f.y + yB, zb);
    const v = Math.abs(z - z0) / uvScale;
    uv.push(offA / uvScale, v, offB / uvScale, v);   // square tiling (u spans the ribbon width in metres / uvScale)
    if (i < n - 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

function buildDashes(off, width, dashLen, gap, z0, z1, y) {
  const pos = [], idx = [];
  let z = z0, k = 0;
  const period = dashLen + gap;
  while (z > z1) {
    const za = z, zb = Math.max(z1, z - dashLen);
    const f0 = roadFrame(za), f1 = roadFrame(zb);
    const a0 = { x: f0.x + f0.rx * (off - width / 2), z: f0.z + f0.rz * (off - width / 2) };
    const a1 = { x: f0.x + f0.rx * (off + width / 2), z: f0.z + f0.rz * (off + width / 2) };
    const b0 = { x: f1.x + f1.rx * (off - width / 2), z: f1.z + f1.rz * (off - width / 2) };
    const b1 = { x: f1.x + f1.rx * (off + width / 2), z: f1.z + f1.rz * (off + width / 2) };
    const base = pos.length / 3;
    pos.push(a0.x, f0.y + y, a0.z, a1.x, f0.y + y, a1.z, b0.x, f1.y + y, b0.z, b1.x, f1.y + y, b1.z);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    z -= period; k++;
    if (k > 400) break;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, whiteMat);
  m.frustumCulled = false;
  return m;
}

const Z_NEAR = 60, Z_FAR = -(COURSE_LEN + 140);
// road surface
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, -5.6, 5.6, 0.0, 0.0, roadMat, 7));
// shoulders (narrow asphalt edge strip)
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, -6.9, -5.6, 0.01, 0.01, shoulderMat, 10));
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, 5.6, 6.9, 0.01, 0.01, shoulderMat, 10));
// white edge lines (mountain pass)
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, -5.22, -5.02, 0.035, 0.035, whiteMat, 10));
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, 5.02, 5.22, 0.035, 0.035, whiteMat, 10));
// solid amber centre line
const centerMat = new THREE.MeshStandardMaterial({ color: 0xd8a520, roughness: 0.5, metalness: 0.0, emissive: 0x2a1c00, emissiveIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
scene.add(buildRibbon(Z_NEAR, Z_FAR, 1.5, -0.085, 0.085, 0.035, 0.035, centerMat, 10));

// ------------------------------------------------------------------ guardrails
const postMat = new THREE.MeshStandardMaterial({ color: 0x232b35, roughness: 0.6, metalness: 0.5, envMapIntensity: 0.4 });
const railMat = new THREE.MeshStandardMaterial({ color: 0x8f97a0, roughness: 0.44, metalness: 0.55, envMapIntensity: 0.32, side: THREE.DoubleSide });
const orangeMat = new THREE.MeshStandardMaterial({ color: 0x9c2f10, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.3 });
const reflectorMat = new THREE.MeshStandardMaterial({ color: 0x2a2000, emissive: 0xffcf3a, emissiveIntensity: 1.6, roughness: 0.4 });

function buildRailBox(z0, z1, step, off, y0, y1, thick, mat) {
  const n = Math.max(2, Math.ceil(Math.abs(z1 - z0) / step) + 1);
  const pos = [], idx = [];
  const ring = [[-thick / 2, y0], [thick / 2, y0], [thick / 2, y1], [-thick / 2, y1]];
  for (let i = 0; i < n; i++) {
    const z = lerp(z0, z1, i / (n - 1));
    const f = roadFrame(z);
    for (const [dl, dy] of ring) {
      pos.push(f.x + f.rx * (off + dl), f.y + dy, f.z + f.rz * (off + dl));
    }
    if (i < n - 1) {
      const a = i * 4, b = (i + 1) * 4;
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        idx.push(a + k, b + k, b + k2, a + k, b + k2, a + k2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

// W-beam ("corrugated") highway guardrail: one swept profile per side instead of three flat slabs.
// Profile points are [offset toward the road (m), height above the road (m)].
const W_PROFILE = [
  [0.000, 0.895],
  [0.070, 0.850],
  [0.070, 0.775],
  [0.018, 0.735],
  [0.070, 0.695],
  [0.070, 0.620],
  [0.000, 0.575],
];
function buildWBeam(z0, z1, step, side, mat) {
  const n = Math.max(2, Math.ceil(Math.abs(z1 - z0) / step) + 1);
  const m = W_PROFILE.length;
  const pos = [], idx = [];
  for (let i = 0; i < n; i++) {
    const z = lerp(z0, z1, i / (n - 1));
    const f = roadFrame(z);
    for (let k = 0; k < m; k++) {
      const lat = side * 7.0 - side * W_PROFILE[k][0];
      pos.push(f.x + f.rx * lat, f.y + W_PROFILE[k][1], f.z + f.rz * lat);
    }
    if (i < n - 1) {
      const a = i * m, b = (i + 1) * m;
      for (let k = 0; k < m - 1; k++) {
        idx.push(a + k, b + k, b + k + 1, a + k, b + k + 1, a + k + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return mesh;
}
for (const side of [-1, 1]) {
  scene.add(buildWBeam(Z_NEAR, Z_FAR, 2.0, side, railMat));
}

// posts
{
  const step = 2.4;
  const count = Math.floor((Z_NEAR - Z_FAR) / step) + 1;
  const geo = new THREE.BoxGeometry(0.13, 1.42, 0.16);
  const posts = new THREE.InstancedMesh(geo, postMat, count * 2);
  const reflectors = new THREE.InstancedMesh(new THREE.BoxGeometry(0.10, 0.13, 0.035), reflectorMat, Math.ceil(count / 3) * 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
  let pi = 0, ri = 0;
  for (let i = 0; i < count; i++) {
    const z = Z_NEAR - i * step;
    const f = roadFrame(z);
    for (const side of [-1, 1]) {
      e.set(0, f.yaw, 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(f.x + f.rx * side * 7.0, f.y + 0.35, f.z + f.rz * side * 7.0), q, sc);
      posts.setMatrixAt(pi++, m4);
      if (i % 3 === 0) {
        m4.compose(new THREE.Vector3(f.x + f.rx * (side * 7.0 - side * 0.088), f.y + 0.735, f.z + f.rz * (side * 7.0 - side * 0.088)), q, sc);
        reflectors.setMatrixAt(ri++, m4);
      }
    }
  }
  posts.count = pi; reflectors.count = ri;
  posts.frustumCulled = false; reflectors.frustumCulled = false;
  scene.add(posts); scene.add(reflectors);
}

// lamp posts on the left barrier
{  const parts = [];
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.10, 8.0, 8);
  const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6);
  const headGeo = new THREE.BoxGeometry(0.55, 0.13, 0.22);
  for (let z = 30; z > -(COURSE_LEN + 130); z -= 42) {
    const f = roadFrame(z);
    const px = f.x + f.rx * -7.6, pz = f.z + f.rz * -7.6;
    const g1 = poleGeo.clone(); g1.translate(px, f.y + 3.4, pz);
    const dirx = -f.rx, dirz = -f.rz;
    const g2 = armGeo.clone();
    g2.rotateZ(Math.PI / 2);
    const arm = new THREE.Matrix4().makeRotationY(Math.atan2(dirz, dirx));
    g2.applyMatrix4(arm);
    g2.translate(px + dirx * 1.05, f.y + 7.35, pz + dirz * 1.05);
    const g3 = headGeo.clone(); g3.translate(px + dirx * 2.05, f.y + 7.30, pz + dirz * 2.05);
    parts.push(g1, g2, g3);
  }
  const merged = mergeGeometries(parts, false);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x5b636b, roughness: 0.55, metalness: 0.7 });
  const lamps = new THREE.Mesh(merged, lampMat);
  lamps.frustumCulled = false;
  scene.add(lamps);
}

// roadside warning sign on the right barrier
{
  const signMat = new THREE.MeshStandardMaterial({ color: 0xe8b31a, roughness: 0.5, metalness: 0.1, emissive: 0x2a1c05, emissiveIntensity: 0.4, side: THREE.DoubleSide });
  const z = -42, f = roadFrame(z);
  const sx = f.x + f.rx * 7.15, sz = f.z + f.rz * 7.15;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), signMat);
  sign.position.set(sx, f.y + 1.55, sz);
  sign.rotation.y = f.yaw;
  sign.rotation.z = Math.PI / 4;
  scene.add(sign);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.75, 6), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.6, roughness: 0.4 }));
  post.position.set(sx, f.y + 0.32, sz);
  scene.add(post);
}

// roadside markers: yellow/black bollards on the outer verge (the old red/white boards at lat -6.95 were
// dropped: they sat inside the new W-beam guardrail and poked through it)
{
  const yellowBlackMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#e8b52a', '#151515'), roughness: 0.55, metalness: 0.15 });

  {
    const step = 26, zEnd = -(COURSE_LEN + 120);
    const count = Math.floor((24 - zEnd) / step) + 1;
    const geo = new THREE.BoxGeometry(0.16, 1.7, 0.16);
    const inst = new THREE.InstancedMesh(geo, yellowBlackMat, count * 2);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
    let ii = 0;
    for (let z = 24; z > zEnd; z -= step) {
      const f = roadFrame(z);
      e.set(0, f.yaw, 0); q.setFromEuler(e);
      for (const side of [-1, 1]) {
        m4.compose(new THREE.Vector3(f.x + f.rx * 7.65 * side, f.y + 0.42, f.z + f.rz * 7.65 * side), q, sc);
        inst.setMatrixAt(ii++, m4);
      }
    }
    inst.count = ii;
    inst.frustumCulled = false;
    scene.add(inst);
  }

  for (const [zz, h, off] of [[-4, 3.6, 8.5], [-34, 2.8, 8.2]]) {
    const f = roadFrame(zz);
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.3), yellowBlackMat);
    p.position.set(f.x + f.rx * off, f.y + h / 2 - 0.3, f.z + f.rz * off);
    scene.add(p);
  }

  // orange banner on a post near the camera (left)
  const z = -7, f = roadFrame(z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.8, 8), new THREE.MeshStandardMaterial({ color: 0x5b5f63, metalness: 0.7, roughness: 0.4 }));
  pole.position.set(f.x + f.rx * -7.9, f.y + 1.85, f.z + f.rz * -7.9);
  scene.add(pole);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.8), new THREE.MeshStandardMaterial({ map: makeStripeTexture('#d2521c', '#6e1f0c'), roughness: 0.7, side: THREE.DoubleSide }));
  banner.position.set(f.x + f.rx * -7.9, f.y + 3.0, f.z + f.rz * -7.9);
  banner.rotation.y = f.yaw;
  scene.add(banner);
}

// ------------------------------------------------------------------ Mt. Akina terrain (world-space heightfield)
// The pass zig-zags down one steep forested hillside; the road is a carved shelf on that hill.
// Terrain height is driven by the nearest centreline point (grid-accelerated lookup, works for the
// switchbacks and the winding finish straight alike): base = road y of that point, with fbm relief
// growing with distance from the road and a shallow ditch/cut-bank right beside the shoulders.
const TR_STEP = 4;
const TR_S0 = -110, TR_S1 = COURSE_LEN + 400;
const TR_N = Math.round((TR_S1 - TR_S0) / TR_STEP) + 1;
const trX = new Float32Array(TR_N), trZ = new Float32Array(TR_N), trY = new Float32Array(TR_N), trS = new Float32Array(TR_N);
let trMinX = 1e9, trMaxX = -1e9, trMinZ = 1e9, trMaxZ = -1e9;
for (let i = 0; i < TR_N; i++) {
  const s = TR_S0 + i * TR_STEP;
  const x = AK.X(s), z = AK.Z(s);
  trX[i] = x; trZ[i] = z; trY[i] = AK.Y(s); trS[i] = s;
  if (x < trMinX) trMinX = x; if (x > trMaxX) trMaxX = x;
  if (z < trMinZ) trMinZ = z; if (z > trMaxZ) trMaxZ = z;
}
const _nr = { u: 0, y: 0, s: 0, d: 0, i: 0, ry: 0 };
// Nearest-centreline lookup. A coarse scan (every 16 m of road) seeds the best sample, then a +/-40 m
// refinement window around it finds the true nearest. Road samples are 4 m apart, so this matches a full
// scan for terrain shaping while avoiding the old ring search's thousands of cell probes on far corners.
const TR_COARSE = 4, TR_WIN = 10;
function nearestRoad(x, z) {
  let best = 0, bd = 1e18;
  for (let i = 0; i < TR_N; i += TR_COARSE) {
    const dx = x - trX[i], dz = z - trZ[i];
    const d2 = dx * dx + dz * dz;
    if (d2 < bd) { bd = d2; best = i; }
  }
  const iLo = Math.max(0, best - TR_WIN), iHi = Math.min(TR_N - 1, best + TR_WIN);
  for (let i = iLo; i <= iHi; i++) {
    const dx = x - trX[i], dz = z - trZ[i];
    const d2 = dx * dx + dz * dz;
    if (d2 < bd) { bd = d2; best = i; }
  }
  const i0 = Math.max(0, best - 1), i1 = Math.min(TR_N - 1, best + 1);
  let tx = trX[i1] - trX[i0], tz = trZ[i1] - trZ[i0];
  const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
  const dx = x - trX[best], dz = z - trZ[best];
  _nr.u = dx * (-tz) + dz * tx;    // signed lateral offset: + = right of travel
  _nr.y = trY[best]; _nr.s = trS[best]; _nr.i = best; _nr.d = Math.sqrt(bd);
  _nr.ry = AK.Y(clamp(trS[best] + dx * tx + dz * tz, TR_S0, TR_S1));   // road elevation at the projection (continuous along s)
  return _nr;
}
// Smooth base elevation field: coarse grid of inverse-distance-weighted road elevations. Gives a
// continuous surface across switchback legs (the nearest sample's elevation flips between legs at
// hairpins -> vertical walls) and a smooth ramp toward the road.
const SF_CELL = 24;
const sfX0 = trMinX - 150, sfZ0 = trMinZ - 160;
const sfNX = Math.ceil((trMaxX - trMinX + 300) / SF_CELL) + 1;
const sfNZ = Math.ceil((trMaxZ - trMinZ + 280) / SF_CELL) + 1;
const sfY = new Float32Array(sfNX * sfNZ);
{
  const D0 = 25;
  for (let j = 0; j < sfNZ; j++) {
    const z = sfZ0 + j * SF_CELL;
    for (let i = 0; i < sfNX; i++) {
      const x = sfX0 + i * SF_CELL;
      let sw = 0, sy = 0;
      for (let k = 0; k < TR_N; k++) {
        const dx = x - trX[k], dz = z - trZ[k];
        const q = dx * dx + dz * dz + D0;
        const w = 1 / (q * q * Math.sqrt(q));   // sharper falloff: local road leg dominates near the road, still continuous across switchbacks
        sw += w; sy += w * trY[k];
      }
      sfY[j * sfNX + i] = sy / sw;
    }
  }
}
function smoothElevation(x, z) {
  const fx = clamp((x - sfX0) / SF_CELL, 0, sfNX - 1.001), fz = clamp((z - sfZ0) / SF_CELL, 0, sfNZ - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const a = sfY[j * sfNX + i], b = sfY[j * sfNX + i + 1], c = sfY[(j + 1) * sfNX + i], d = sfY[(j + 1) * sfNX + i + 1];
  return a + (b - a) * tx + (c - a + (d - c - b + a) * tx) * tz;
}
function terrainHeight(nr, x, z) {
  const d = Math.abs(nr.u);
  // base elevation: exact (continuous along s) road elevation near the road, blending into the smooth
  // weighted field by d=16 m so terrain between switchback legs tilts instead of forming a cliff
  const wLocal = 1 - smoothstep(11, 26, d);   // flat shoulder out to the prop line (billboards at ~10.9 m), bank rises beyond
  const baseY = smoothElevation(x, z) * (1 - wLocal) + nr.ry * wLocal;
  // relief away from the road shell; the corridor between switchback legs stays clean (steep grass bank)
  const w1 = smoothstep(8, 46, d), w2 = smoothstep(9, 22, d), w3 = smoothstep(10, 26, d);
  const big = (fbm2(x * 0.012 + 5.1, z * 0.012, 4) - 0.5) * 26;
  const mid = (fbm2(x * 0.045 + 1.7, z * 0.045 + 2.2, 3) - 0.5) * 5.0;
  const fine = (fbm2(x * 0.16 + 8.0, z * 0.16, 2) - 0.5) * 1.1;
  // corridor sits ~0.35 m below the road surface so grid interpolation can never poke through the asphalt
  const carve = 0.35 - 0.33 * smoothstep(6.4, 12.0, d);
  const edge = smoothstep(6.9, 12.5, d);
  return baseY - carve + big * w1 + mid * w2 + fine * w3 + edge * 0.55;
}
function terrainAt(x, z) { return terrainHeight(nearestRoad(x, z), x, z); }
function terrainOffsetAt(x, z) { return terrainAt(x, z) - nearestRoad(x, z).y; }

{
  // grid resolution follows the course bounding box so cell size stays ~9 m x ~4.5 m
  const NU = clamp(Math.round((trMaxX - trMinX + 300) / 7), 104, 700);
  const NZ = clamp(Math.round((trMaxZ - trMinZ + 280) / 3.6), 200, 700);
  const pos = [], col = [], uvs = [], idx = [];
  const cFor = new THREE.Color(0x33422a), cFor2 = new THREE.Color(0x4a5330), cEarth = new THREE.Color(0x5c4e36);
  const cRock = new THREE.Color(0x6a6559), cDark = new THREE.Color(0x222d1f), cAut = new THREE.Color(0x8a5f2a);
  const tmp = new THREE.Color();
  let xMin = trMinX, xMax = trMaxX, zMin = trMinZ, zMax = trMaxZ;
  xMin -= 150; xMax += 150; zMin -= 160; zMax += 120;
  const x0 = xMin, x1 = xMax, z0 = zMin, z1 = zMax;
  for (let j = 0; j < NZ; j++) {
    const z = lerp(z0, z1, j / (NZ - 1));
    for (let i = 0; i < NU; i++) {
      const x = lerp(x0, x1, i / (NU - 1));
      const nr = nearestRoad(x, z);
      const y = terrainHeight(nr, x, z);
      pos.push(x, y, z);
      uvs.push(x / 9, z / 9);
      const nB = fbm2(x * 0.018 + 5.1, z * 0.018, 4);
      const nS2 = fbm2(x * 0.06 + 1.7, z * 0.06, 3);
      tmp.copy(cFor).lerp(cFor2, smoothstep(0.40, 0.70, nB) * 0.85);
      tmp.lerp(cAut, smoothstep(0.58, 0.80, nS2) * 0.50);
      tmp.lerp(cEarth, smoothstep(0.60, 0.86, fbm2(x * 0.11 + 9.0, z * 0.11, 2)) * 0.40);
      const d = Math.abs(nr.u);
      const bank = smoothstep(20, 7, d) * (1 - smoothstep(6.5, 8.5, d) * 0.5);
      tmp.lerp(cRock, smoothstep(0.35, 0.85, bank) * 0.42);
      const shade = 0.80 + 0.30 * (fbm2(x * 0.03 + 2.0, z * 0.03, 2) - 0.5);
      col.push(tmp.r * shade, tmp.g * shade, tmp.b * shade);
    }
  }
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NU - 1; i++) {
      const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color(2.6, 2.45, 2.2), roughness: 0.95, metalness: 0.0 });
  // CC0 ground PBR (PolyHaven "Aerial grass rock", 1K JPG) tiled in world XZ; loaded async on top of the
  // vertex-colour base (the vertex colours act as a tint over the texture).
  {
    const L = new THREE.TextureLoader();
    const tb = './assets/tex/ground/aerial_grass_rock_';
    L.load(tb + 'diff_1k.jpg', (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      terrainMat.map = t; terrainMat.needsUpdate = true;
    });
    L.load(tb + 'nor_gl_1k.jpg', (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
      terrainMat.normalMap = t; terrainMat.normalScale.set(0.8, 0.8); terrainMat.needsUpdate = true;
    });
  }
  const m = new THREE.Mesh(g, terrainMat);
  m.frustumCulled = false;
  scene.add(m);
}

// far mountain range: polar heightfield ring around the valley (sits on the terrain heightfield and
// rises into ridged-noise peaks). Baked vertex colours: slope shading + elevation tint + dusk haze
// by distance to the road, so the ranges fade into the horizon like real atmospheric perspective.
{
  const _fmAkina = TRACK_ID === 'akina';
  const CX = _fmAkina ? -1200 : (trMinX + trMaxX) / 2;
  const CZ = _fmAkina ? -650 : (trMinZ + trMaxZ) / 2;
  const SECT = 240, RINGS = 44;
  const R0 = _fmAkina ? 820 : Math.max(760, Math.hypot(trMaxX - trMinX, trMaxZ - trMinZ) * 0.5 + 260);
  const R1 = _fmAkina ? 5600 : R0 + 4800;
  const LIFT0 = _fmAkina ? 1900 : R0 + 700;
  const tx0 = trMinX - 150, tx1 = trMaxX + 150, tz0 = trMinZ - 160, tz1 = trMaxZ + 120;
  const radii = [];
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    radii.push(R0 + (R1 - R0) * Math.pow(t, 1.35));
  }
  function mountainLift(x, z, r) {
    const t = clamp((r - LIFT0) / 2300, 0, 1);   // starts beyond the terrain box so there is no boundary wall
    const s = t * t * (3 - 2 * t);
    if (s <= 0) return 0;
    let n = 0, amp = 1, freq = 1, norm = 0;
    for (let o = 0; o < 5; o++) {
      const v = fbm2(x * 0.00046 * freq + 11.3 * o + 3.1, z * 0.00046 * freq + 5.9 * o + 7.4, 3);
      const ridge = 1 - Math.abs(2 * v - 1);
      n += ridge * ridge * amp;
      norm += amp; amp *= 0.52; freq *= 2.07;
    }
    n /= norm;
    const elev = 180 + 420 * t;
    return s * elev * (0.22 + 1.05 * n);
  }
  const nVerts = (RINGS + 1) * SECT;
  const pos = new Float32Array(nVerts * 3);
  const liftOf = new Float32Array(nVerts);
  const distOf = new Float32Array(nVerts);
  for (let i = 0; i <= RINGS; i++) {
    const r = radii[i];
    for (let j = 0; j < SECT; j++) {
      const a = (j / SECT) * Math.PI * 2;
      const x = CX + Math.cos(a) * r, z = CZ + Math.sin(a) * r;
      const nr = nearestRoad(x, z);
      const y0 = terrainHeight(nr, x, z);
      const inside = (x > tx0 && x < tx1 && z > tz0 && z < tz1);
      const lift = inside ? 0 : mountainLift(x, z, r);
      const k = i * SECT + j;
      pos[k * 3] = x;
      pos[k * 3 + 1] = inside ? y0 - 6 : y0 + lift;
      pos[k * 3 + 2] = z;
      liftOf[k] = lift;
      distOf[k] = nr.d;
    }
  }
  const idx = new Uint32Array(RINGS * SECT * 6);
  let ii = 0;
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SECT; j++) {
      const j2 = (j + 1) % SECT;
      const a = i * SECT + j, b = i * SECT + j2, c = (i + 1) * SECT + j, d = (i + 1) * SECT + j2;
      idx[ii++] = a; idx[ii++] = c; idx[ii++] = b;
      idx[ii++] = b; idx[ii++] = c; idx[ii++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const nrm = g.attributes.normal.array;
  const col = new Float32Array(nVerts * 3);
  const cLow = new THREE.Color(0x2b3833), cRock = new THREE.Color(0x565b66), cHigh = new THREE.Color(0x8d8f9b);
  const cHaze = new THREE.Color(0xc8adaa);
  const tc = new THREE.Color();
  for (let k = 0; k < nVerts; k++) {
    const lift = liftOf[k];
    tc.copy(cLow).lerp(cRock, smoothstep(60, 260, lift)).lerp(cHigh, smoothstep(300, 620, lift));
    const nd = Math.abs(nrm[k * 3] * SUN_DIR.x + nrm[k * 3 + 1] * SUN_DIR.y + nrm[k * 3 + 2] * SUN_DIR.z);
    const shade = 0.5 + 0.65 * nd + 0.16 * Math.max(0, nrm[k * 3 + 1]);
    tc.multiplyScalar(shade);
    const hf = 1 - Math.exp(-Math.pow(distOf[k] / 2700, 1.7));
    tc.lerp(cHaze, hf);
    col[k * 3] = tc.r; col[k * 3 + 1] = tc.g; col[k * 3 + 2] = tc.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  scene.add(m);
}

// checkpoint gantries over the road (start / finish arches come from track_props)
// Gate positions are shared with track_props (chevron/flags keep clear of them).
const GATE_Z = TRACK.gateZ;
const GATE_LABELS = TRACK.gateLabels;
{
  const redSteel = new THREE.MeshStandardMaterial({ color: 0xa6331c, roughness: 0.55, metalness: 0.25 });
  const stripedMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#e8b52a', '#151515'), roughness: 0.6, metalness: 0.1 });
  for (let gi = 0; gi < GATE_Z.length; gi++) {
    const z = GATE_Z[gi], label = GATE_LABELS[gi];
    const f = roadFrame(z);
    const colGeo = new THREE.BoxGeometry(0.7, 7.5, 0.7);
    for (const side of [-1, 1]) {
      const c = new THREE.Mesh(colGeo, redSteel);
      c.position.set(f.x + f.rx * side * 7.75, f.y + 3.75, f.z + f.rz * side * 7.75);
      c.rotation.y = f.yaw;
      scene.add(c);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.78, 2.2, 0.78), stripedMat);
      st.position.set(f.x + f.rx * side * 7.75, f.y + 1.1, f.z + f.rz * side * 7.75);
      st.rotation.y = f.yaw;
      scene.add(st);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16.8, 1.0, 1.0), redSteel);
    beam.position.set(f.x, f.y + 7.5, f.z); beam.rotation.y = f.yaw;
    scene.add(beam);
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#12100e'; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#e8b52a'; g.lineWidth = 6; g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#e8b52a'; g.font = 'bold 58px Bahnschrift, Segoe UI, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 256, 68);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(f.x - f.tx * 0.55, f.y + 7.05, f.z - f.tz * 0.55); sign.rotation.y = f.yaw;
    scene.add(sign);
  }
}

// ------------------------------------------------------------------ Mt. Akina trees: alpha-card conifers + autumn maples
// Each tree is 3 crossed alpha-cutout cards (6 tris) with a canvas-painted needle / leaf texture, instanced
// like before. Feathery painted silhouettes read far more natural than stacked cones.
function makeConiferCardTexture() {
  const W = 640, H = 1024;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(1337);
  const cx = W / 2, top = 16, bottom = H - 20, span = bottom - top;
  const tiers = 8;
  const rAt = (y) => {
    const t = clamp((y - top) / span, 0, 1);
    return (300 * Math.pow(t, 0.80) + 8) * (0.78 + 0.22 * Math.abs(Math.sin((t * tiers + 0.1) * Math.PI)));
  };
  // solid core so the crown isn't see-through
  g.fillStyle = 'rgb(14, 28, 16)';
  for (let y = top + 8; y < bottom; y += 3) {
    const r = rAt(y) * 0.74;
    g.fillRect(cx - r, y, r * 2, 3.6);
  }
  // feathery needle strokes
  g.lineCap = 'round';
  for (let i = 0; i < 20000; i++) {
    const y = top + rnd() * span;
    const r = rAt(y);
    const u = rnd() * 2 - 1;
    const side = u < 0 ? -1 : 1;
    const ax = cx + u * r * (0.55 + rnd() * 0.48);
    const light = rnd();
    const hue = 104 + Math.floor(rnd() * 24);
    const sat = 26 + Math.floor(rnd() * 22);
    const lig = Math.floor(8 + light * 13 + (1 - Math.abs(u)) * 3);
    g.strokeStyle = `hsla(${hue},${sat}%,${lig}%,${0.5 + rnd() * 0.5})`;
    g.lineWidth = 0.9 + rnd() * 1.6;
    const ang = side * (0.35 + rnd() * 0.9) + 0.3 + rnd() * 0.45;
    const len = 5 + rnd() * 13;
    g.beginPath(); g.moveTo(ax, y);
    g.lineTo(ax + Math.sin(ang) * len, y + Math.cos(ang) * len * 0.45);
    g.stroke();
  }
  // a few darker branches for depth
  for (let i = 0; i < 260; i++) {
    const y = top + 20 + rnd() * (span - 20);
    const r = rAt(y);
    const side = rnd() < 0.5 ? -1 : 1;
    g.strokeStyle = `rgba(14,26,15,${0.35 + rnd() * 0.3})`;
    g.lineWidth = 1.5 + rnd() * 2.2;
    g.beginPath();
    g.moveTo(cx + side * 4, y + 5);
    g.quadraticCurveTo(cx + side * r * 0.5, y + 4, cx + side * r * (0.75 + rnd() * 0.2), y + rnd() * 10 - 2);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function makeMapleCardTexture() {
  const W = 512, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rnd = mulberry32(4242);
  const blobs = [[256, 190, 150, 118], [168, 250, 110, 92], [346, 244, 112, 96], [238, 320, 118, 82], [290, 140, 96, 76], [180, 138, 86, 70]];
  g.fillStyle = 'rgb(92, 34, 10)';
  for (const [bx, by, rx, ry] of blobs) {
    g.beginPath(); g.ellipse(bx, by, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 7000; i++) {
    const b = blobs[Math.floor(rnd() * blobs.length)];
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
    const x = b[0] + Math.cos(a) * b[2] * rr * 1.02;
    const y = b[1] + Math.sin(a) * b[3] * rr * 1.02;
    const warm = rnd();
    const hue = 14 + warm * 24;                 // rust red -> orange -> amber
    const sat = 46 + rnd() * 24;
    const lig = 17 + rnd() * 20 + (1 - y / H) * 6;
    g.fillStyle = `hsla(${hue},${sat}%,${lig}%,${0.55 + rnd() * 0.45})`;
    const sz = 1.6 + rnd() * 3.2;
    g.beginPath(); g.ellipse(x, y, sz, sz * (0.6 + rnd() * 0.5), rnd() * 3.14, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function buildCardTreeGeo(w, h, y0, planes) {
  const parts = [];
  for (let k = 0; k < planes; k++) {
    const g = new THREE.PlaneGeometry(w, h, 1, 1);
    g.translate(0, y0 + h / 2, 0);
    g.rotateY(k * Math.PI / planes);
    parts.push(g);
  }
  return mergeGeometries(parts, false);
}
{
  const rnd = mulberry32(2323);
  const coniferGeo = buildCardTreeGeo(5.6, 9.0, 0.5, 3);
  const mapleGeo = buildCardTreeGeo(4.6, 4.6, 1.1, 3);
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.2, 6); trunkGeo.translate(0, 1.6, 0);
  const conMat = new THREE.MeshStandardMaterial({ map: makeConiferCardTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 });
  // real 3D pine (CC0 PolyHaven pine_sapling_small) rendered to an alpha card in Blender; canvas card is the fallback
  new THREE.TextureLoader().load('./assets/trees/pine_card_1.png', (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    conMat.map = t; conMat.needsUpdate = true;
  });
  const mapleMat = new THREE.MeshStandardMaterial({ map: makeMapleCardTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 });
  // real 3D broadleaf (CC0 PolyHaven island_tree_02) rendered in Blender and recoloured to autumn; canvas card is fallback
  new THREE.TextureLoader().load('./assets/trees/maple_card.png', (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    mapleMat.map = t; mapleMat.needsUpdate = true;
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 0.95, metalness: 0.0 });
  const N_NEAR = 1300, N_FAR = 4600, N_MAPLE = 360;
  const nearInst = new THREE.InstancedMesh(coniferGeo, conMat, N_NEAR);
  const farInst = new THREE.InstancedMesh(coniferGeo, conMat, N_FAR);
  const mapleInst = new THREE.InstancedMesh(mapleGeo, mapleMat, N_MAPLE);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, N_NEAR + N_MAPLE);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  const col = new THREE.Color(), pos3 = new THREE.Vector3();
  let nNear = 0, nFar = 0, nMaple = 0, nTrunk = 0;
  const place = (s, lat, scale, isMaple) => {
    const f = roadFrame(-s);
    const x = f.x + f.rx * lat, z = f.z + f.rz * lat;
    const nr = nearestRoad(x, z);
    if (Math.abs(nr.u) < 13.2) return false;   // keep the wide card crowns out of the chase-camera's face
    const y = terrainAt(x, z) - 0.25;
    e.set(0, rnd() * 6.28, 0); q.setFromEuler(e); sc.set(scale, scale * (0.92 + rnd() * 0.22), scale);
    m4.compose(pos3.set(x, y, z), q, sc);
    if (isMaple) {
      if (nMaple >= N_MAPLE) return false;
      mapleInst.setMatrixAt(nMaple, m4);
      col.setHSL(0.05 + rnd() * 0.05, 0.08 + rnd() * 0.22, 0.84 + rnd() * 0.16);   // subtle tint over the painted leaves
      mapleInst.setColorAt(nMaple, col);
      nMaple++;
    } else if (scale >= 0.72 && nNear < N_NEAR && rnd() < 0.34) {
      nearInst.setMatrixAt(nNear, m4);
      col.setHSL(0.28 + rnd() * 0.06, 0.05 + rnd() * 0.20, 0.80 + rnd() * 0.20);     // tint variation over the needle texture
      nearInst.setColorAt(nNear, col);
      nNear++;
    } else {
      if (nFar >= N_FAR) return false;
      farInst.setMatrixAt(nFar, m4);
      col.setHSL(0.27 + rnd() * 0.07, 0.05 + rnd() * 0.18, 0.76 + rnd() * 0.24);
      farInst.setColorAt(nFar, col);
      nFar++;
    }
    return true;
  };
  // scatter: dense belts along both sides of the road and lower valley, sparse higher up the mountain
  let tries = 0;
  while ((nNear < N_NEAR || nFar < N_FAR || nMaple < N_MAPLE) && tries < 44000) {
    tries++;
    const s = 10 + rnd() * (COURSE_LEN + 120);
    let lat;
    const r = rnd();
    if (r < 0.50) lat = 12.5 + rnd() * 38;          // right side belt (valley edge)
    else if (r < 0.90) lat = -(12.5 + rnd() * 60);  // left side belt (mountain wall)
    else lat = (rnd() < 0.5 ? -1 : 1) * (70 + rnd() * 110);
    const isMaple = rnd() < 0.11;
    place(s, lat, 0.70 + rnd() * 0.75, isMaple);
  }
  nearInst.count = nNear; farInst.count = nFar; mapleInst.count = nMaple; trunkInst.count = nTrunk;
  nearInst.instanceMatrix.needsUpdate = true; farInst.instanceMatrix.needsUpdate = true;
  mapleInst.instanceMatrix.needsUpdate = true; trunkInst.instanceMatrix.needsUpdate = true;
  if (nearInst.instanceColor) nearInst.instanceColor.needsUpdate = true;
  if (farInst.instanceColor) farInst.instanceColor.needsUpdate = true;
  if (mapleInst.instanceColor) mapleInst.instanceColor.needsUpdate = true;
  nearInst.frustumCulled = false; farInst.frustumCulled = false; mapleInst.frustumCulled = false; trunkInst.frustumCulled = false;
  scene.add(nearInst, farInst, mapleInst, trunkInst);
}

// ------------------------------------------------------------------ car
function buildCar(colorHex, opts = {}) {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({
    color: colorHex, metalness: 0.35, roughness: 0.34, clearcoat: 0.8,
    clearcoatRoughness: 0.05, envMapIntensity: 1.1,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x05070a, metalness: 0.92, roughness: 0.06, clearcoat: 1.0,
    clearcoatRoughness: 0.03, envMapIntensity: 1.8,
  });
  const carbon = new THREE.MeshPhysicalMaterial({
    color: 0x050608, metalness: 0.15, roughness: 0.82, clearcoat: 0.15,
    clearcoatRoughness: 0.40, envMapIntensity: 0.12,
  });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.96, metalness: 0.0 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.1 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x2a0000, emissive: 0xff140a, emissiveIntensity: 5.5, roughness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xaeb4ba, roughness: 0.18, metalness: 1.0, envMapIntensity: 1.4 });

  // ---------- body loft
  const stations = [
    { z: -2.30, w: 0.76, yTop: 0.42, ySh: 0.33, wTop: 0.48 },
    { z: -2.02, w: 0.86, yTop: 0.47, ySh: 0.36, wTop: 0.56 },
    { z: -1.68, w: 0.97, yTop: 0.55, ySh: 0.40, wTop: 0.64 },
    { z: -1.30, w: 1.04, yTop: 0.67, ySh: 0.44, wTop: 0.72 },
    { z: -0.90, w: 1.09, yTop: 0.82, ySh: 0.48, wTop: 0.78 },
    { z: -0.45, w: 1.11, yTop: 0.91, ySh: 0.50, wTop: 0.83 },
    { z: 0.00, w: 1.12, yTop: 0.95, ySh: 0.52, wTop: 0.84 },
    { z: 0.50, w: 1.13, yTop: 0.94, ySh: 0.53, wTop: 0.84 },
    { z: 1.00, w: 1.15, yTop: 0.89, ySh: 0.54, wTop: 0.86 },
    { z: 1.45, w: 1.18, yTop: 0.82, ySh: 0.55, wTop: 0.90 },
    { z: 1.85, w: 1.15, yTop: 0.76, ySh: 0.53, wTop: 0.93 },
    { z: 2.15, w: 1.08, yTop: 0.71, ySh: 0.50, wTop: 0.94 },
    { z: 2.30, w: 1.01, yTop: 0.67, ySh: 0.47, wTop: 0.94 },
  ];
  const PER = 5;
  const zs = [], ws = [], yTs = [], ySs = [], wTs = [];
  for (const s of stations) { zs.push(s.z); ws.push(s.w); yTs.push(s.yTop); ySs.push(s.ySh); wTs.push(s.wTop); }
  const zS = sampleCurve(zs, PER), wS = sampleCurve(ws, PER), yTS = sampleCurve(yTs, PER),
        ySS = sampleCurve(ySs, PER), wTS = sampleCurve(wTs, PER);
  const NS = zS.length, NR = 36;
  const rings = [];
  const ctrl = new THREE.Vector3();
  for (let i = 0; i < NS; i++) {
    const w = wS[i], yT = yTS[i], yS = ySS[i], wT = wTS[i];
    const dy = Math.max(0.01, yT - yS);
    const pts = [
      [0, 0.17],
      [0.90 * w, 0.175],
      [w, yS],
      [0.995 * w, yS + 0.25 * dy],
      [0.97 * w, yS + 0.62 * dy],
      [wT, yT - 0.010],
      [0.50 * wT, yT],
      [0, yT],
      [-0.50 * wT, yT],
      [-wT, yT - 0.010],
      [-0.97 * w, yS + 0.62 * dy],
      [-0.995 * w, yS + 0.25 * dy],
      [-w, yS],
      [-0.90 * w, 0.175],
    ].map(([x, y]) => new THREE.Vector3(x, y, 0));
    const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.2);
    const ring = [];
    for (let r = 0; r < NR; r++) ring.push(curve.getPointAt(r / NR));
    rings.push(ring);
  }

  const pos = [], nor = [], idxPaint = [], idxGlass = [], idxCarbon = [];
  for (let i = 0; i < NS; i++) {
    for (let r = 0; r < NR; r++) {
      const p = rings[i][r];
      pos.push(p.x, p.y, zS[i]);
    }
  }
  const ringIndex = (i, r) => i * NR + (r % NR);
  for (let i = 0; i < NS - 1; i++) {
    for (let r = 0; r < NR; r++) {
      const a = ringIndex(i, r), b = ringIndex(i, r + 1), c = ringIndex(i + 1, r), d = ringIndex(i + 1, r + 1);
      const p0 = pos[a * 3], p1 = pos[a * 3 + 1], p2 = pos[a * 3 + 2];
      const q0 = pos[d * 3], q1 = pos[d * 3 + 1], q2 = pos[d * 3 + 2];
      const cx = (p0 + q0) / 2, cy = (p1 + q1) / 2, cz = (p2 + q2) / 2;
      let target = idxPaint;
      const topRegion = cy > (ySS[i] + 0.50 * (yTS[i] - ySS[i])) && Math.abs(cx) < 0.52;
      if (topRegion && cz > 0.32 && cz < 2.06) target = idxCarbon;
      target.push(a, b, c, b, d, c);
    }
  }
  // end caps
  const frontCenter = NS * NR, rearCenter = NS * NR + 1;
  pos.push(0, (0.17 + yTS[0]) / 2, zS[0], 0, (0.17 + yTS[NS - 1]) / 2, zS[NS - 1]);
  for (let r = 0; r < NR; r++) {
    const a = ringIndex(0, r), b = ringIndex(0, r + 1);
    idxPaint.push(frontCenter, a, b);
    const c = ringIndex(NS - 1, r), d = ringIndex(NS - 1, r + 1);
    idxCarbon.push(rearCenter, c, d);
  }
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const all = idxPaint.concat(idxGlass, idxCarbon);
  bodyGeo.setIndex(all);
  bodyGeo.addGroup(0, idxPaint.length, 0);
  bodyGeo.addGroup(idxPaint.length, idxGlass.length, 1);
  bodyGeo.addGroup(idxPaint.length + idxGlass.length, idxCarbon.length, 2);
  bodyGeo.computeVertexNormals();
  const body = new THREE.Mesh(bodyGeo, [paint, glass, carbon]);
  g.add(body);

  // ---------- wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.07, 0.52), carbon);
  wing.position.set(0, 1.46, 2.08); wing.rotation.x = -0.08;
  g.add(wing);
  const gurney = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.05, 0.02), carbon);
  gurney.position.set(0, 1.495, 2.335); gurney.rotation.x = -0.08;
  g.add(gurney);
  for (const sx of [-1.15, 1.15]) {
    const ep = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.30, 0.66), carbon);
    ep.position.set(sx, 1.47, 2.08); ep.rotation.x = -0.08;
    g.add(ep);
  }
  for (const sx of [-0.55, 0.55]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.80, 1.55),
      new THREE.Vector3(sx, 1.16, 1.84),
      new THREE.Vector3(sx, 1.43, 2.05),
    ]);
    const sup = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.055, 8, false), carbon);
    g.add(sup);
  }

  // engine cover spine, red accents, glass window and roof fin
  const deckSlope = 0.135;
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.012, 1.20), chrome);
  spine.position.set(0, 0.875, 1.17); spine.rotation.x = deckSlope;
  g.add(spine);
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x7a0c0c, roughness: 0.4, metalness: 0.3, clearcoat: 1 });
  for (const sx of [-0.50, 0.50]) {
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.010, 1.20), accentMat);
    accent.position.set(sx, 0.878, 1.17); accent.rotation.x = deckSlope;
    g.add(accent);
  }
  const engineGlassMat = new THREE.MeshStandardMaterial({ color: 0x050607, metalness: 0.0, roughness: 0.9, envMapIntensity: 0.0 });
  const engineGlass = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.012, 0.56), engineGlassMat);
  engineGlass.position.set(0, 0.900, 0.78); engineGlass.rotation.x = deckSlope;
  g.add(engineGlass);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.075, 0.62), carbon);
  fin.position.set(0, 0.905, 0.62); fin.rotation.x = deckSlope;
  g.add(fin);
  const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.02, 1.20), carbon);
  roofPanel.position.set(0, 0.885, -0.35); roofPanel.rotation.x = -0.13;
  g.add(roofPanel);

  // ---------- rear fascia
  const fasciaZ = 2.312;
  // flat black rear panel sitting inside the red tail section
  const rearPanel = new THREE.Mesh(new THREE.BoxGeometry(1.80, 0.34, 0.03), carbon);
  rearPanel.position.set(0, 0.460, 2.30);
  g.add(rearPanel);

  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.020, 0.02), lampMat);
  lightBar.position.set(0, 0.585, fasciaZ); g.add(lightBar);
  const discGeo = new THREE.CircleGeometry(0.055, 20);
  for (const sx of [-0.74, -0.58, 0.58, 0.74]) {
    const disc = new THREE.Mesh(discGeo, lampMat);
    disc.position.set(sx, 0.548, fasciaZ + 0.004);
    g.add(disc);
  }
  for (const sx of [-0.66, 0.66]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.02), carbon);
    housing.position.set(sx, 0.548, fasciaZ - 0.012);
    g.add(housing);
  }
  const grilleMat = new THREE.MeshStandardMaterial({ map: grilleTex, color: 0xffffff, roughness: 0.5, metalness: 0.4 });
  for (const sx of [-0.50, 0.50]) {
    const gp = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.20), grilleMat);
    gp.position.set(sx, 0.455, fasciaZ + 0.002);
    g.add(gp);
  }
  const slatMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.6, metalness: 0.3 });
  for (let i = 0; i < 3; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(1.40, 0.009, 0.016), slatMat);
    slat.position.set(0, 0.335 + i * 0.026, fasciaZ - 0.004); g.add(slat);
  }

  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.095, 0.02), new THREE.MeshStandardMaterial({ color: 0x8f9088, roughness: 0.7 }));
  plate.position.set(0, 0.405, fasciaZ + 0.006); g.add(plate);

  if (opts.stripes) {
    const sm = new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.35, metalness: 0.1 });
    for (const sx of [-0.17, 0.17]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.012, 2.30), sm);
      st.position.set(sx, 0.955, 0.25); st.rotation.x = deckSlope;
      g.add(st);
      const rv = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.26, 0.012), sm);
      rv.position.set(sx, 0.47, fasciaZ + 0.008);
      g.add(rv);
    }
  }

  const vMat = new THREE.MeshStandardMaterial({ color: 0x3a0504, emissive: 0xc01008, emissiveIntensity: 0.9 });
  for (const s of [-1, 1]) {
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.13, 0.012), vMat);
    v.position.set(s * 0.055, 0.44, fasciaZ + 0.012);
    v.rotation.z = -s * 0.55;
    g.add(v);
  }

  // exhausts
  for (const sx of [-0.18, 0.18]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.098, 0.20, 18), chrome);
    ex.rotation.x = Math.PI / 2; ex.position.set(sx, 0.265, fasciaZ + 0.02); g.add(ex);
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.21, 16), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    inner.rotation.x = Math.PI / 2; inner.position.set(sx, 0.265, fasciaZ + 0.025); g.add(inner);
  }

  // diffuser
  const diff = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 0.52), carbon);
  diff.position.set(0, 0.110, 2.10); diff.rotation.x = 0.16; g.add(diff);
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.20, 0.50), carbon);
    fin.position.set(i * 0.25, 0.12, 2.11); fin.rotation.x = 0.16; g.add(fin);
  }

  // ---------- wheels
  const tireGeo = new THREE.CylinderGeometry(0.365, 0.365, 0.31, 22);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.225, 0.225, 0.315, 18);
  rimGeo.rotateZ(Math.PI / 2);
  for (const sz of [-1.42, 1.42]) {
    for (const sx of [-0.94, 0.94]) {
      const t = new THREE.Mesh(tireGeo, rubber); t.position.set(sx, 0.365, sz); g.add(t);
      const r = new THREE.Mesh(rimGeo, rimMat); r.position.set(sx, 0.365, sz); g.add(r);
    }
  }

  // mirrors
  for (const sx of [-0.98, 0.98]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.03), carbon);
    stalk.position.set(sx * 0.93, 0.93, -0.50); g.add(stalk);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.085, 0.10), paint);
    mir.position.set(sx, 0.94, -0.53); g.add(mir);
  }

  // roof intake
  const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.05, 0.26), carbon);
  scoop.position.set(0, 1.155, -0.30); g.add(scoop);

  // contact shadow + red glow
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.0), new THREE.MeshBasicMaterial({
    map: shadowTex, transparent: true, depthWrite: false, opacity: 0.85, color: 0x000000,
  }));
  sh.rotation.x = -Math.PI / 2; sh.position.set(0, 0.015, 0); g.add(sh);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 7.0), new THREE.MeshBasicMaterial({
    map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.40,
  }));
  glow.rotation.x = -Math.PI / 2; glow.position.set(0, 0.02, 2.4); g.add(glow);

  if (opts.lights) {
    for (const sx of [-0.62, 0.62]) {
      const pl = new THREE.PointLight(0xff1a06, 6, 8, 2);
      pl.position.set(sx, 0.42, 2.55);
      g.add(pl);
    }
  }

  return g;
}

// ------------------------------------------------------------------ post
const composer = new EffectComposer(renderer);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.34, 0.25, 2.1);
composer.addPass(bloom);

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(W, H) },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uNitro: { value: 0 },
    uDrift: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uNitro;
    uniform float uDrift;
    varying vec2 vUv;

    float hash11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

    void main(){
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      // very light vertical heat-haze shimmer at speed
      uv.x += sin(uv.y * 96.0 - uTime * 9.0 + sin(uv.y * 31.0 + uTime * 2.3)) * 0.00055 * uSpeed
            * smoothstep(0.22, 0.50, uv.y) * smoothstep(0.94, 0.62, uv.y);

      float r2 = dot(d, d);
      // chromatic dispersion grows with speed, then a touch more on nitro
      float ca = 0.004 + 0.004 * uSpeed + 0.004 * uNitro;
      vec2 off = d * r2 * ca;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;

      // radial speed lines: fine elongated streaks confined to the screen edges/corners (central ~70% stays clean),
      // warm tint weighted by speed, blue nitro tint only in the outermost ring
      float rr = length(d * vec2(1.0, 0.72)) * 1.9;
      float edge = smoothstep(0.62, 1.10, rr);
      float outer = smoothstep(0.86, 1.15, rr);
      float fastW = smoothstep(0.32, 0.95, uSpeed);
      if (edge > 0.001 && fastW > 0.001) {
        float ang = atan(d.y, d.x);
        float slots = 156.0;
        float fa = ang / 6.2831853 * slots;
        float slot = floor(fa);
        float fslot = fract(fa) - 0.5;
        float h1 = hash11(slot * 1.37 + 4.1);
        float h2 = hash11(slot * 7.13 + 1.7);
        float present = smoothstep(0.44, 0.66, h1);
        float lineCore = 1.0 - smoothstep(0.0, 0.32, abs(fslot));
        float phase = rr * (2.7 + h2 * 1.7) - uTime * (2.2 + h2 * 2.0) + h1 * 9.0;
        float fph = fract(phase);
        float dash = smoothstep(0.0, 0.16, fph) * smoothstep(0.70, 0.48, fph);
        float lines = present * lineCore * dash;
        col += vec3(1.0, 0.88, 0.72) * lines * edge * fastW * (0.15 + 0.09 * uNitro);
        col += vec3(0.55, 0.80, 1.0) * lines * outer * fastW * uNitro * 0.20;
      }

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.90, 1.00, 1.10), smoothstep(0.34, 0.0, l) * 0.55);
      col = mix(col, col * vec3(1.07, 1.00, 0.91), smoothstep(0.55, 1.15, l) * 0.55);

      col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.28);
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, 1.22 + 0.06 * uDrift);

      float v = smoothstep(0.92, 0.30, length(d * vec2(1.0, 0.86)) * 1.05);
      col *= mix(0.62, 1.0, v);

      float g = fract(sin(dot(uv * uRes + uTime * 13.7, vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * 0.012;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
const gradePass = new ShaderPass(gradeShader);
composer.addPass(gradePass);
composer.addPass(new OutputPass());

// Render scale: post targets (scene render + bloom + grade) run at 80% of 1920x1080 and OutputPass upscales to the
// full canvas. HUD is DOM so it stays native; this keeps frame time inside the 60 fps budget on integrated GPUs.
const RENDER_SCALE = 0.8;
composer.setPixelRatio(RENDER_SCALE);
gradePass.uniforms.uRes.value.set(W * RENDER_SCALE, H * RENDER_SCALE);
// frame-level renderer.info totals (reset once per rendered frame; see renderStats() hook)
renderer.info.autoReset = false;

// ------------------------------------------------------------------ procedural atmosphere & pooled particle FX
const props = createTrackProps(scene, { roadFrame, terrainAt, sunDir: SUN_DIR, camera, courseLen: COURSE_LEN, gateZ: GATE_Z, trackEn: TRACK.en });
const fxSys = createFx(scene);



// ==================================================================== GAME
// ------------------------------------------------------------------ HUD refs
const hudPos = document.getElementById('pos');
const hudPostot = document.getElementById('postot');
const hudTimer = document.getElementById('timer');
const hudProgText = document.getElementById('progtext');
const hudProgFill = document.getElementById('progfill');
const hudProgDot = document.getElementById('progdot');
const hudSpeed = document.getElementById('speed');
const hudN2o = document.getElementById('n2ofill');
const hudWarn = document.getElementById('offroad');
const hudBest = document.getElementById('best');
const hudGear = document.getElementById('gear');
const hudGearBox = document.getElementById('gearbox');
const hudRpmBar = document.getElementById('rpmbar');
const hudRpmFill = document.getElementById('rpmfill');
const hudN2oRow = document.getElementById('n2orow');
const hudHb = document.getElementById('hb');
const hudDrifting = document.getElementById('drifting');
const hudDriftFill = document.getElementById('driftfill');
const hudPosPop = document.getElementById('pospop');
const hudToast = document.getElementById('toast');
const flavorBar = document.getElementById('radio-bar');
const flavorSpeaker = document.getElementById('radio-speaker');
const flavorText = document.getElementById('radio-text');
const flavorAvatar = document.getElementById('radio-avatar');
let flavorShown = false;
const startLights = document.getElementById('startlights');
const sl1 = document.getElementById('sl1');
const sl2 = document.getElementById('sl2');
const sl3 = document.getElementById('sl3');
const overlay = document.getElementById('overlay');
const overlayPanel = document.getElementById('ov-panel');
const overlayKicker = document.getElementById('ov-kicker');
const overlayTitle = document.getElementById('ov-title');
const overlaySub = document.getElementById('ov-sub');
const overlayStats = document.getElementById('ov-stats');
const overlayCta = document.getElementById('ov-cta');
const ovK = [document.getElementById('ov-k1'), document.getElementById('ov-k2'), document.getElementById('ov-k3')];
const ovV = [document.getElementById('ov-v1'), document.getElementById('ov-v2'), document.getElementById('ov-v3')];
const ovS = [document.getElementById('ov-s1'), document.getElementById('ov-s2'), document.getElementById('ov-s3')];
const minimap = document.getElementById('minimap');
const mmCtx = minimap.getContext('2d');

// HUD write caches: DOM text/style/class is only touched when the value actually changes.
const HUDC = Object.create(null);
const SL_CLASS = ['slamp', 'slamp red', 'slamp green'];
let prevPos = 0, prevShiftTimer = 0;

function hudText(el, key, val) {
  if (HUDC[key] === val) return;
  HUDC[key] = val;
  if (el) el.textContent = val;
}
function hudStyle(el, key, prop, val) {
  if (HUDC[key] === val) return;
  HUDC[key] = val;
  if (el) el.style[prop] = val;
}
function hudClass(el, key, cls, on) {
  on = !!on;
  if (HUDC[key] === on) return;
  HUDC[key] = on;
  if (el) el.classList.toggle(cls, on);
}

// transient toasts / position pop (CSS animation restarted by reflow)
function showToast(text, cls) {
  if (!hudToast) return;
  hudToast.textContent = text;
  hudToast.className = cls || '';
  void hudToast.offsetWidth;
  hudToast.classList.add('show');
}
function showPosPop(text, good) {
  if (!hudPosPop) return;
  hudPosPop.textContent = text;
  hudPosPop.className = good ? 'good' : 'bad';
  void hudPosPop.offsetWidth;
  hudPosPop.classList.add('show');
}
function triggerShiftFlash() {
  if (hudRpmBar) {
    hudRpmBar.classList.remove('flash');
    void hudRpmBar.offsetWidth;
    hudRpmBar.classList.add('flash');
  }
  if (hudGearBox) {
    hudGearBox.classList.remove('flash');
    void hudGearBox.offsetWidth;
    hudGearBox.classList.add('flash');
  }
}
// clear the flash class once its 120ms white overlay animation finishes (CSS also keeps its end state at opacity 0 via `both`)
if (hudRpmBar) hudRpmBar.addEventListener('animationend', (e) => { if (!e.pseudoElement || e.pseudoElement === '::after') hudRpmBar.classList.remove('flash'); });
if (hudGearBox) hudGearBox.addEventListener('animationend', (e) => { if (!e.pseudoElement || e.pseudoElement === '::after') hudGearBox.classList.remove('flash'); });

// GO! / OFF ROAD banner (single #offroad element; cached writes, driven deterministically by state.time in updateHUD)
function setHudWarn(text, color, op) {
  if (HUDC.warnTxt !== text) { HUDC.warnTxt = text; if (hudWarn) hudWarn.textContent = text; }
  if (HUDC.warnCol !== color) { HUDC.warnCol = color; if (hudWarn) hudWarn.style.color = color; }
  if (HUDC.warnOp !== op) { HUDC.warnOp = op; if (hudWarn) hudWarn.style.opacity = op; }
}

function fmtTimer(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec * 100) % 100);
  return `0${m}:${String(s).padStart(2, '0')}:${String(cs).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ course helpers
const START_Z = 0, FINISH_Z = -COURSE_LEN, ROAD_HALF = 5.55, RAIL_HALF = 6.5;
const CAR_HALF_W = 1.05, CAR_HALF_L = 2.45;
const CAR_BODY_L = 4.66, CAR_BODY_W = 2.12;   // real body extents (nose -2.345..tail +2.30, mirrors 2.06)
const CONTACT_L = 4.74, CONTACT_W = 2.22;   // contact detection: centre distance (both axes) below these = touching
const SEP_Z = 4.86, SEP_W = 2.46;           // hard separation: centre spacing enforced while bodies overlap (with margin for yaw)
const ROAD_RANGE = START_Z - FINISH_Z; // 5000 m
const SPLITS = [0.25, 0.5, 0.75];      // split checkpoints (fraction of ROAD_RANGE)

function clampLat(v) { return clamp(v, -RAIL_HALF + 0.5, RAIL_HALF - 0.5); }
function roadLen(z) { return START_Z - z; }

// ------------------------------------------------------------------ story-mode hooks (inert in free mode: story.enabled=false, SEG.active=false, EV empty)
// Chapter segments use absolute s-coordinates measured from START_Z (0). When SEG.active, resetRace shifts the
// whole grid behind SEG.startS, splits/finish/HUD are evaluated against the segment, and free-mode records are untouched.
const story = { enabled: false, hook: null, paused: false, chapterEnded: false };
const SEG = { active: false, startS: 0, endS: ROAD_RANGE, startLabel: null, endLabel: null };
const EV = new Map(); // event type -> Set<listener>
let evtCount = 0;

function on(type, fn) {
  if (typeof fn !== 'function') return () => {};
  let set = EV.get(type);
  if (!set) { set = new Set(); EV.set(type, set); }
  if (!set.has(fn)) { set.add(fn); evtCount++; }
  return () => off(type, fn);
}
function off(type, fn) {
  const set = EV.get(type);
  if (!set || !set.has(fn)) return;
  set.delete(fn);
  evtCount = Math.max(0, evtCount - 1);
  if (set.size === 0) EV.delete(type);
}
// synchronous event dispatch; zero work when nobody listens (free mode)
function emit(type, payload) {
  if (evtCount === 0) return;
  const set = EV.get(type);
  if (!set || set.size === 0) return;
  for (const fn of set) {
    try { fn(payload); } catch (err) { console.error('[game] listener failed for ' + type, err); }
  }
}
// invoke the story engine hook exactly once per game step (or per rAF frame when the step does not run)
function storyStep(dt, inStep) {
  const hook = story.hook;
  if (!hook) return;
  try { hook.onTick(dt, { inStep: !!inStep }); }
  catch (err) { console.error('[story] onTick failed', err); }
}

// chapter segment switching: rebuilds #progbar ticks and #proglabels for the active range and invalidates HUD caches
function setSegment(seg) {
  if (seg) {
    SEG.active = true;
    SEG.startS = seg.startS ?? 0;
    SEG.endS = seg.endS ?? ROAD_RANGE;
    SEG.startLabel = seg.startLabel || null;
    SEG.endLabel = seg.endLabel || null;
  } else {
    SEG.active = false;
    SEG.startS = 0;
    SEG.endS = ROAD_RANGE;
    SEG.startLabel = null;
    SEG.endLabel = null;
  }
  rebuildProgressBar();
}
function getSegment() {
  return { active: SEG.active, startS: SEG.startS, endS: SEG.endS };
}
function rebuildProgressBar() {
  const startS = SEG.active ? SEG.startS : 0;
  const endS = SEG.active ? SEG.endS : ROAD_RANGE;
  const range = Math.max(1, endS - startS);
  const bar = document.getElementById('progbar');
  if (bar) {
    for (const el of Array.from(bar.querySelectorAll('.ptick'))) el.remove();
    for (const z of GATE_Z) {
      const s = roadLen(z);
      if (SEG.active && !(s > startS && s < endS)) continue;
      const tick = document.createElement('i');
      tick.className = 'ptick';
      tick.style.left = (SEG.active ? ((s - startS) / range * 100) : (s / ROAD_RANGE * 100)).toFixed(2) + '%';
      bar.appendChild(tick);
    }
  }
  const labelSpans = document.querySelectorAll('#proglabels span');
  const startLabelEl = document.querySelector('#proglabels .start') || labelSpans[0] || null;
  const finLabel = document.querySelector('#proglabels .fin');
  if (startLabelEl) startLabelEl.textContent = SEG.active ? (SEG.startLabel || ('START · ' + startS + ' M')) : 'START';
  if (finLabel) finLabel.textContent = SEG.active ? (SEG.endLabel || ('FINISH · ' + endS + ' M')) : ('FINISH · ' + TRACK.en.replace('MT. ', '') + ' ' + ROAD_RANGE + ' M');
  const progText = document.getElementById('progtext');
  if (progText) progText.textContent = '0 / ' + range + ' M';
  delete HUDC.progText; delete HUDC.progFill; delete HUDC.progDot;
}
function attachStory(hook) {
  if (!hook || typeof hook.onTick !== 'function') return () => {};
  story.hook = hook;
  story.enabled = true;
  return () => {
    if (story.hook === hook) {
      story.hook = null;
      story.enabled = false;
      story.paused = false;
      story.chapterEnded = false;
    }
  };
}
function setStoryPaused(v) { story.paused = !!v; }
function setStoryChapterEnded(v) { story.chapterEnded = !!v; }
function getStoryRuntime() {
  return {
    mode: story.enabled,
    paused: story.paused,
    chapterEnded: story.chapterEnded,
    segment: { active: SEG.active, startS: SEG.startS, endS: SEG.endS },
  };
}
// finish payload shared by segment arrival and full-course finish (allocated only once per run)
function makeFinishPayload(kind, endS, finishTime) {
  return {
    kind, endS, time: state.time, finishTime, pos: state.pos,
    splits: [state.splits[0], state.splits[1], state.splits[2]],
    railHit: state.railHit, playerZ: player.z, aiZ: aiCars.map((a) => a.z),
  };
}

// signed curvature of the road centreline (1/m): positive = bends toward +lat (right) while driving forward
function roadCurv(z) {
  return AK.kappa(clamp(-z, AK.S0 + 1, AK.S1 - 1));
}

// 视觉滑移角：正常走线只露出很小的车头偏角；手刹漂移时车头明显指向弯内（drift 负责额外甩尾角）
function driftVisualYaw(p, speedAbs) {
  const slip = Math.atan2(p.latV, Math.max(6, speedAbs));
  // 连续方向因子：latV 过零时甩尾角平滑穿 0，不再在反打/换向的一帧内翻转 25-34 度；
  // 横向速度还很小（<2 m/s）时先不让车头空甩，避免「车还没横移车头先甩出去」
  const dirF = clamp(p.latV / 2.5, -1, 1) * clamp(Math.abs(p.latV) / 2, 0, 1);
  const driftYaw = p.drift * dirF * (0.30 + 0.22 * Math.min(1, speedAbs / 35));
  const steerYaw = p.steer * 0.05 * (1 - p.drift);
  const limit = 0.34 + 0.32 * p.drift;
  return clamp(-(slip * (0.85 + 0.35 * p.drift) + steerYaw + driftYaw), -limit, limit);
}

// ------------------------------------------------------------------ handling tune (all fixed constants -> deterministic stepGame)
const TUNE = Object.freeze({
  // drivetrain
  maxSpeed: 68, nitroSpeed: 83, vHardCap: 118,
  accel: 21, accelNitro: 35,
  tractionBase: 0.40, tractionSpan: 0.60, tractionSpanV: 36,   // launch traction curve (0-100 km/h in ~2.5s)
  vmaxSoftWindow: 5, vmaxSoftLead: 1.5,                     // drive tapers to zero as v -> vmax
  drag: 0.00125, rollRes: 0.25, engineBrake: 1.25,           // coast decel = engineBrake + rollRes (~1.5 m/s^2) + drag
  brakeDecel: 26.0,                                          // 68 -> 0 m/s in ~2.5s
  // pedals / steering smoothing
  throttleK: 16, brakeK: 14, steerK: 12, steerReturnK: 15,   // throttleK=16: <0.15 within 150ms of release
  // reverse
  revMax: 11, revAccel: 9, revHoldTime: 0.1, revLimit: 50,
  // nitro (nitroPower 0..1 blends thrust and vmax continuously)
  nitroUpK: 6, nitroDownK: 3, nitroConsume: 0.30, nitroRegen: 0.055, nitroMinV: 8, nitroArm: 0.15,
  // lateral grip (non-drift): speed-sensitive lateral accel + latV cap
  curveGrip: 1.0,                                            // centrifugal coupling with road curvature: latV += -v|v|*kappa*curveGrip*dt
  latSpeedRef: 22, latAccel: 46, latDamp: 5.2,
  latSpeedLow: 13.5, latSpeedHigh: 11.5, latSpeedHiFrom: 22, latSpeedHiSpan: 30,
  hiSteerFrom: 22, hiSteerFalloff: 0.052,                    // at v>=45: aLat <= ~21 m/s^2
  // handbrake drift: cut drive, bleed speed, rear steps out; low lateral cap keeps the slide controllable
  hbLatDamp: 3.0, hbLatAccelMul: 0.85, hbDecel: 4.6, hbLatSpeed: 7.5, hbDrive: 0.3,
  driftUpK: 8, driftDownK: 2.4, driftMinV: 6.5, driftSlipOn: 9.5, driftSteerMin: 0.18,
  driftRegripK: 2.4,                                         // how quickly grip returns after releasing the handbrake
  // guardrail / offroad
  railLat: RAIL_HALF - 0.55, railLatDamp: 0.35, railHitMin: 1.2, railLoss: 0.035, railKick: 0.22, railCool: 0.65,
  railScrapeDrag: 2.2, railScrapeDragCap: 12,                             // wall-riding scrub capped at 12 m/s^2 (+ drive cut 0.3): full-throttle wall ride still bleeds speed
  railPeel: 20, railPeelTime: 1.0, peelSteerMax: 0.75,                    // wall peeling assist after rail contact so straightening frees the car (<0.5s)
  offroadDrag: 1.1, offroadDragCap: 20, offroadLatDamp: 2.5,              // shoulder drag capped so 200+ km/h is not a wall but 60 km/h full throttle still bleeds
  // gearbox
  gearThresholds: Object.freeze([10, 20, 32, 46, 60]),
  gearRpmMin: 0.22, gearRpmSpan: 0.78, shiftTimer: 0.25, shiftRpm: 0.35,
  topGearVmax: 72,                                           // 6th gear revs out at 72 m/s: ~0.74 rpm at 68 m/s cruise, nitro top speed pins the red zone
});

// ------------------------------------------------------------------ AI tune (deterministic, fixed constants)
const AI_TUNE = Object.freeze({
  baseVmax: Object.freeze([60.2, 60.9, 61.6, 62.3, 63.0, 63.7, 64.4]),
  bias0: -0.45, biasStep: 0.15,
  // racing line from normalized road curvature: out on entry, in at apex, back to centre on exit
  curvRef: 5.2, lineA: 3.4, lineB: 2.2, lineD: 34, lineClamp: 2.7, lineTotalClamp: 3.2,
  // lateral motion
  latMax: 4.7, latHard: 4.9, latSpeed: 3.5, latGain: 4.0, latResp: 8.0,
  // traffic
  corridor: 2.3, look: 12, lookLead: 1.35, lookFar: 96, blockDist: 6, blockFactor: 0.97, passOffset: 2.8,
  slowClosing: 12, slowCorridor: 3.4,
  passClear: 2.5, sideDz: 5.0, sideCorridor: 3.2,
  yieldLook: 14, yieldLead: 0.9, yieldFar: 44, yieldClosing: 1.0,
  overlapDz: 4.3, overlapDl: 1.95, overlapPush: 2.15,
  // speed profile
  launchRamp: 5.0, launchDrop: 0.0, curvSlow: 0.0, accelK: 5.2, cornerLat: 33, cornerBrake: 1.0, cornerBrakeDecel: 26, cornerAccel: 17,
  // rubber band: AI ahead of the player ease off (1 - rubberSlow); AI behind the player get 1 + rubberFast * k
  // plus a relative-to-player.v pace floor (just passed: 1 - relDrop of player.v, far behind: 1 + relGain)
  rubberSlow: 0.022, rubberFast: 0.055, rubberRange: 25, relDrop: 0.05, relGain: 0.06,
  coastSpeed: 20, coastK: 0.9,
});


// Driver profiles: same car physics, different pace / cornering / launch / line / nerve.
// Story cars (BLUE 凯 / GREEN 岚 / SILVER 银狐 / VIOLET 隼) keep their original overall pace
// so story chapter targets stay calibrated; the three privateer cars (AMBER/ORANGE/CYAN)
// are archetypes: steady, straight-line, technical.
const AI_DRIVERS = [
  { key: 'kai',    name: '凯',   archetype: '精准 · 高弯速 · 不让线', vmax: 59.9, cornerLat: 34.8, brakeDecel: 27, accel: 17.5, launchRamp: 4.2, accelK: 5.8, lineA: 3.4, lineB: 2.2, bias: -0.20, wobble: 0.004, wobbleF: 0.9, corridor: 2.10, passOffset: 2.70, yieldBias: 0.55 },
  { key: 'amber',  name: 'AMBER', archetype: '稳健 · 保守让车', vmax: 58.8, cornerLat: 29.8, brakeDecel: 24, accel: 16.0, launchRamp: 4.8, accelK: 5.0, lineA: 3.0, lineB: 2.0, bias: 0.20, wobble: 0.012, wobbleF: 1.1, corridor: 2.40, passOffset: 2.90, yieldBias: 1.05 },
  { key: 'lan',    name: '岚',   archetype: '激进 · 猛起步 · 毛躁', vmax: 60.8, cornerLat: 33.1, brakeDecel: 26, accel: 16.8, launchRamp: 3.2, accelK: 6.4, lineA: 3.8, lineB: 2.6, bias: -0.05, wobble: 0.020, wobbleF: 1.7, corridor: 1.90, passOffset: 2.55, yieldBias: 0.35 },
  { key: 'silver', name: '银狐', archetype: '数据 · 标准线 · 极稳', vmax: 62.3, cornerLat: 33.0, brakeDecel: 26, accel: 17.0, launchRamp: 5.0, accelK: 5.2, lineA: 3.5, lineB: 2.3, bias: 0.32, wobble: 0.004, wobbleF: 0.7, corridor: 2.25, passOffset: 2.85, yieldBias: 0.90 },
  { key: 'orange', name: 'ORANGE', archetype: '直线车 · 发卡慢', vmax: 63.8, cornerLat: 27.6, brakeDecel: 22, accel: 14.6, launchRamp: 3.3, accelK: 6.2, lineA: 2.7, lineB: 1.8, bias: 0.45, wobble: 0.015, wobbleF: 1.3, corridor: 2.30, passOffset: 2.80, yieldBias: 0.80 },
  { key: 'sun',    name: '隼',   archetype: '山神 · 慢热 · 高弯速', vmax: 63.4, cornerLat: 34.2, brakeDecel: 28, accel: 17.4, launchRamp: 5.4, accelK: 5.0, lineA: 3.3, lineB: 2.1, bias: 0.00, wobble: 0.003, wobbleF: 0.6, corridor: 2.20, passOffset: 2.75, yieldBias: 0.20 },
  { key: 'cyan',   name: 'CYAN', archetype: '技术流 · 弯道好 · 直线一般', vmax: 59.6, cornerLat: 35.0, brakeDecel: 27, accel: 17.4, launchRamp: 4.8, accelK: 5.6, lineA: 3.6, lineB: 2.4, bias: -0.35, wobble: 0.010, wobbleF: 1.5, corridor: 2.35, passOffset: 2.95, yieldBias: 1.10 },
];

function aiCurvRaw(z) {
  return AK.kappa(clamp(-z, -8, COURSE_LEN + 20)) * 144;   // same units as the old second-difference measure (kappa * 12^2)
}
function aiCurvN(z) { return clamp(aiCurvRaw(z) / AI_TUNE.curvRef, -1, 1); }
function aiLine(z, drv) {
  let cn = 0;
  if (z <= -14) cn = aiCurvN(z) * smoothstep(-14, -90, z);
  const A = drv ? drv.lineA : AI_TUNE.lineA, B = drv ? drv.lineB : AI_TUNE.lineB;
  return clamp(A * cn - B * aiCurvN(z - AI_TUNE.lineD), -AI_TUNE.lineClamp, AI_TUNE.lineClamp);
}
// corner-speed profile: lateral-accel limit + braking (backward pass) + acceleration (forward pass)
const CS_STEP = 4, CS_S0 = -40, CS_S1 = ROAD_RANGE + 160;
const CS_N = Math.round((CS_S1 - CS_S0) / CS_STEP) + 1;
function buildCornerProfile(cornerLat, dBrake, dAccel) {
  const arr = new Float32Array(CS_N);
  for (let i = 0; i < CS_N; i++) {
    const s2 = CS_S0 + i * CS_STEP;
    const k = Math.abs(AK.kappa(s2));
    arr[i] = k > 1e-4 ? Math.min(75, Math.sqrt(cornerLat / k)) : 75;
  }
  for (let i = CS_N - 2; i >= 0; i--) {
    const lim = Math.sqrt(arr[i + 1] * arr[i + 1] + 2 * dBrake * CS_STEP);
    if (lim < arr[i]) arr[i] = lim;
  }
  for (let i = 1; i < CS_N; i++) {
    const lim = Math.sqrt(arr[i - 1] * arr[i - 1] + 2 * dAccel * CS_STEP);
    if (lim < arr[i]) arr[i] = lim;
  }
  return arr;
}
// reference profile (player/QA autopilot): global AI_TUNE.cornerLat
const csV = buildCornerProfile(AI_TUNE.cornerLat, AI_TUNE.cornerBrakeDecel, AI_TUNE.cornerAccel);
function cornerSpeedAtArr(arr, z) {
  const f = clamp((-z - CS_S0) / CS_STEP, 0, CS_N - 1.001);
  const i = Math.floor(f), t = f - i;
  return arr[i] + (arr[i + 1] - arr[i]) * t;
}
function cornerSpeedAt(z) { return cornerSpeedAtArr(csV, z); }
function aiCurvSpeed(z) {
  const a = Math.abs(aiCurvN(z)), b = Math.abs(aiCurvN(z - 18));
  return a > b ? a : b;
}

// ------------------------------------------------------------------ cars
const hero = buildDetailedCar(0xa8000e, { lights: true, shadowTex, glowTex, jetTex, reverseLights: true });
scene.add(hero);
const heroJets = hero.userData.jets || [];
const heroWheels = hero.userData.wheels || [];

const AI_COLORS = [0x0a35b8, 0xc8900e, 0x1c9a5a, 0x8a9198, 0xb04a10, 0x6a2ea8, 0x0e8fa8];
const AI_NAMES = ['BLUE', 'AMBER', 'GREEN', 'SILVER', 'ORANGE', 'VIOLET', 'CYAN'];
// distinct body kits per opponent: every AI car is a different model (wing/roof/tail/exhaust kit + proportions + trim)
const AI_STYLES = [
  { wing: 'gt', tail: 'bar', exhaust: 'quad', roof: 'none', canards: true, stripes: true, coolTail: true, accentColor: 0xe8b52a, rimColor: 0xd8dde2, scale: [1.02, 0.97, 1.05] },
  { wing: 'duck', tail: 'twin', exhaust: 'twin', roof: 'scoopfin', canards: false, accentColor: 0x16181c, rimColor: 0xc09040, scale: [0.98, 1.03, 0.96] },
  { wing: 'double', tail: 'bar', exhaust: 'single', roof: 'fin', canards: true, accentColor: 0xf0f0f0, rimColor: 0x2a2d33, scale: [1.0, 1.0, 1.0] },
  { wing: 'none', tail: 'quad', exhaust: 'twin', roof: 'scoop', canards: false, accentColor: 0x2a6bd8, rimColor: 0x9298a0, scale: [0.97, 1.02, 1.03] },
  { wing: 'gt', tail: 'quad', exhaust: 'quad', roof: 'fin', canards: true, accentColor: 0x18120c, rimColor: 0x8c8f96, scale: [1.04, 0.95, 1.02] },
  { wing: 'duck', tail: 'twin', exhaust: 'single', roof: 'scoop', canards: false, accentColor: 0xd0d4da, rimColor: 0x3a3f47, scale: [0.99, 1.04, 0.95] },
  { wing: 'double', tail: 'bar', exhaust: 'twin', roof: 'scoop', canards: true, accentColor: 0xff5a1e, rimColor: 0xe0e4e8, scale: [1.03, 0.96, 1.0] },
];
// 2x4 staggered grid behind the start line (z = +behind): row1: AI blue/amber, row2: AI green + PLAYER (right),
// row3: AI silver/violet, row4: AI orange/cyan. Player starts 3rd of 8.
const PLAYER_START_Z = 11, PLAYER_START_LAT = 1.9, PLAYER_START_POS = 3;
const AI_LANES = [-1.9, 1.9, -1.9, 1.9, -1.9, 1.9, -1.9];
const AI_GRID_Z = [4, 4, 11, 18, 18, 25, 25];
const aiCars = AI_COLORS.map((color, i) => {
  const st = AI_STYLES[i];
  const g = buildDetailedCar(color, {
    stripes: !!st.stripes, coolTail: !!st.coolTail, shadowTex, glowTex,
    wing: st.wing, roof: st.roof, tail: st.tail, exhaust: st.exhaust, canards: !!st.canards,
    accentColor: st.accentColor, rimColor: st.rimColor,
  });
  if (st.scale) g.scale.set(st.scale[0], st.scale[1], st.scale[2]);
  scene.add(g);
  g.userData.aiWheels = g.userData.wheels || [];
  const drv = AI_DRIVERS[i];
  const baseVmax = drv.vmax;
  return {
    name: AI_NAMES[i], group: g, index: i, drv, csV: buildCornerProfile(drv.cornerLat, drv.brakeDecel, drv.accel),
    z: AI_GRID_Z[i],
    lat: AI_LANES[i], latV: 0, accelLat: 0, roll: 0, slip: 0,
    v: 0,
    baseVmax,
    bias: drv.bias,
    prefSide: i % 2 === 0 ? 1 : -1,
    targetLat: AI_LANES[i],
    passSide: 0, passTarget: -2, avoidT: 0, avoidSide: 1,
    finished: false, finishTime: 0,
  };
});

// ------------------------------------------------------------------ input
const keys = Object.create(null);
// any driving key (WASD / arrows / Shift / Space) or Enter / R also resumes from UI pause
const UNPAUSE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space', 'Enter', 'KeyR']);
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (uiPaused && UNPAUSE_KEYS.has(e.code)) setUiPaused(false);
  if (e.code === 'KeyR') resetRace();
  if (e.code === 'Enter' && state.phase !== 'racing') resetRace();
  audioUnlock();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// ------------------------------------------------------------------ audio (procedural WebAudio soundscape, see audio.js)
const audioSys = createAudioSystem();
function audioUnlock() {
  try { audioSys.unlock(); } catch (err) { /* audio is optional: never break the game */ }
}
function updateAudio(dt, paused) {
  try { audioSys.update(dt, state, player, paused); } catch (err) { /* ignore audio errors */ }
}

// ------------------------------------------------------------------ HUD buttons (mute / pause) + UI pause flag
// uiPaused only gates the tick's stepGame call; stepGame itself has no pause logic so qa_harness is unaffected.
let uiPaused = false;
const btnMute = document.getElementById('btnMute');
const btnPause = document.getElementById('btnPause');
const hudPaused = document.getElementById('paused');
function setUiPaused(v) {
  const next = !!v && state.phase === 'racing';
  if (next === uiPaused) return;
  uiPaused = next;
  if (hudPaused) hudPaused.classList.toggle('show', uiPaused);
  if (btnPause) {
    btnPause.classList.toggle('active', uiPaused);
    btnPause.setAttribute('aria-pressed', uiPaused ? 'true' : 'false');
    btnPause.setAttribute('aria-label', uiPaused ? '继续比赛' : '暂停');
    btnPause.title = uiPaused ? '继续比赛' : '暂停';
  }
}
function refreshMuteButton() {
  if (!btnMute) return;
  const m = audioSys.isMuted();
  btnMute.classList.toggle('muted', m);
  btnMute.setAttribute('aria-pressed', m ? 'true' : 'false');
  btnMute.setAttribute('aria-label', m ? '取消静音' : '静音');
  btnMute.title = m ? '取消静音' : '静音';
}
refreshMuteButton();
if (btnMute) {
  btnMute.addEventListener('pointerdown', (e) => e.preventDefault());   // keep focus off the button so Space/Enter driving keys never re-click it
  btnMute.addEventListener('click', (e) => {
    e.preventDefault(); btnMute.blur();
    audioUnlock();
    audioSys.setMuted(!audioSys.isMuted());
    refreshMuteButton();
  });
}
if (btnPause) {
  btnPause.addEventListener('pointerdown', (e) => e.preventDefault());
  btnPause.addEventListener('click', (e) => {
    e.preventDefault(); btnPause.blur();
    if (state.phase !== 'racing') return;
    setUiPaused(!uiPaused);
  });
}

// ------------------------------------------------------------------ state
// best-time records are keyed by course length so old 1.92 km records cannot leak into the 5 km run
const BEST_KEY = TRACK.bestKey;
const SPLITS_KEY = BEST_KEY + '_splits';
const state = {
  phase: 'ready',      // ready | racing | finished
  time: 0,
  pos: PLAYER_START_POS,
  best: parseFloat(localStorage.getItem(BEST_KEY) || '0') || 0,
  bestSplits: null,    // best run's 25% / 50% / 75% split times (seconds), null until a best run with splits is stored
  splits: [0, 0, 0],   // current run's split times (0 = not reached yet)
  topSpeed: 0,         // highest forward speed reached this run (m/s)
  shake: 0,
  finishTime: 0,
  // VFX pulse fields: railHit increments on every guardrail impact (sparks), railContact is true while scraping, railSide -1/+1
  railHit: 0,
  railContact: false,
  railSide: 0,
  crashHit: 0,
};
function loadBestSplits() {
  if (!(state.best > 0)) return null;
  try {
    const raw = localStorage.getItem(SPLITS_KEY);
    if (!raw) return null;
    const a = JSON.parse(raw);
    if (Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) return [a[0], a[1], a[2]];
  } catch (err) { /* ignore corrupt best splits */ }
  return null;
}
state.bestSplits = loadBestSplits();
const player = {
  z: PLAYER_START_Z, lat: PLAYER_START_LAT, latV: 0,
  v: 0, yaw: 0,
  throttle: 0, brake: 0, steer: 0, nitro: 0.78, nitroPower: 0, nitroActive: false, nitroLock: false,
  offroad: false, hitCool: 0, railCool: 0, railPeelT: 0, railOffT: 0,
  gear: 1, rpm: 0, shiftTimer: 0,
  drift: 0, handbrake: false, hbSlide: 0,
  reversing: false, revHold: 0,
  // VFX pulse (written by stepGame collisions/guardrail impacts, read by updateScene only): kind 1 = rail, 2 = car contact
  hitFx: { seq: 0, kind: 0, side: 0, strength: 0, time: 0 },
};
const AI_TOTAL = aiCars.length + 1;

// story event edge snapshots (plain scalars + preallocated AI z buffer; only written when the race steps)
let prevPosFrame = PLAYER_START_POS, prevRailHit = 0, prevNitroActive = false, prevNitroLock = false;
const prevAiZ = new Float64Array(7);

// transient visual smoothing state (never read by gameplay logic)
const VIS = {
  roll: 0, pitch: 0, heave: 0, heaveV: 0,
  camLat: 0, camLookLat: 0, wheelSpin: 0, wheelSteer: 0, camDist: 7.3,
};
// chase camera state (module-level, reused every frame; never read by gameplay logic)
const cam = {
  dist: 6.9, h: 1.35, lat: 0, lookLat: 0, fov: 46,
  prevV: 0, accel: 0, prevNitro: false, nitroKick: 0, fovKick: 0, fovKickHold: 0,
  impactT: 0, impactAmp: 0, lastHitSeq: 0, lastSimTime: 0,
  fwdX: 0, fwdY: 0, fwdZ: -1,
};
function resetCam() {
  cam.dist = 6.9; cam.h = 1.35; cam.lat = 0; cam.lookLat = 0; cam.fov = 46;
  cam.prevV = 0; cam.accel = 0; cam.prevNitro = false; cam.nitroKick = 0; cam.fovKick = 0; cam.fovKickHold = 0;
  cam.impactT = 0; cam.impactAmp = 0; cam.lastHitSeq = player.hitFx ? player.hitFx.seq : 0; cam.lastSimTime = 0;
  cam.fwdX = 0; cam.fwdY = 0; cam.fwdZ = -1;
}
// reusable per-frame FX context (mutated in updateScene, no allocations per frame)
const fxCtx = {
  player, state, hero, camera, fx: 0, fy: 0, fz: 0, ftx: 0, fty: 0, ftz: 0, frx: 0, frz: 0, roadFrame,
};

function resetRace(opts) {
  // optional story arguments: {startS?, endS?, story?, startLabel?, endLabel?}; no args keeps the free-mode grid/behavior
  if (opts) {
    if (opts.startS !== undefined || opts.endS !== undefined) {
      setSegment({ startS: opts.startS ?? 0, endS: opts.endS ?? ROAD_RANGE, startLabel: opts.startLabel, endLabel: opts.endLabel });
    }
    if (opts.story === false) setSegment(null);
  }
  story.chapterEnded = false;
  state.phase = 'racing';
  setUiPaused(false);
  state.time = 0;
  state.pos = PLAYER_START_POS;
  state.finishTime = 0;
  state.topSpeed = 0;
  state.splits[0] = 0; state.splits[1] = 0; state.splits[2] = 0;
  state.shake = 0;
  state.railHit = 0;
  state.railContact = false;
  state.railSide = 0;
  state.crashHit = 0;
  // presentation-layer resets (toasts / position pop / shift flash / delta trackers)
  prevPos = PLAYER_START_POS;
  prevShiftTimer = 0;
  if (hudToast) hudToast.className = '';
  if (hudPosPop) { hudPosPop.className = ''; hudPosPop.textContent = ''; }
  if (hudRpmBar) hudRpmBar.classList.remove('flash');
  if (hudGearBox) hudGearBox.classList.remove('flash');
  player.z = PLAYER_START_Z; player.lat = PLAYER_START_LAT; player.latV = 0; player.v = 0; player.yaw = 0;
  player.throttle = 0; player.brake = 0; player.steer = 0;
  player.nitro = 0.78; player.nitroPower = 0; player.nitroActive = false; player.nitroLock = false;
  player.offroad = false; player.hitCool = 0; player.railCool = 0; player.railPeelT = 0; player.railOffT = 1;
  player.gear = 1; player.rpm = 0; player.shiftTimer = 0;
  player.drift = 0; player.handbrake = false; player.hbSlide = 0;
  player.reversing = false; player.revHold = 0;
  player.hitFx.kind = 0; player.hitFx.side = 0; player.hitFx.strength = 0; player.hitFx.time = 0;
  VIS.roll = 0; VIS.pitch = 0; VIS.heave = 0; VIS.heaveV = 0;
  VIS.camLat = 0; VIS.camLookLat = 0; VIS.wheelSpin = 0; VIS.wheelSteer = 0; VIS.camDist = 7.3;
  resetCam();
  fxSys.reset(player.hitFx.seq);
  camera.fov = 46;
  camera.updateProjectionMatrix();
  aiCars.forEach((ai, i) => {
    ai.z = AI_GRID_Z[i];
    ai.lat = AI_LANES[i]; ai.latV = 0; ai.accelLat = 0; ai.roll = 0; ai.slip = 0;
    ai.targetLat = AI_LANES[i];
    ai.passSide = 0; ai.passTarget = -2; ai.avoidT = 0; ai.avoidSide = 1;
    ai.v = 0;
    ai.finished = false; ai.finishTime = 0;
  });
  // story chapter segment: shift the whole starting grid relatively so the chapter start line sits at s = SEG.startS
  // (player.z = 11 - startS, aiCars[i].z = AI_GRID_Z[i] - startS); the standard grid constants above stay untouched
  if (SEG.active) {
    const shift = SEG.startS;
    player.z = PLAYER_START_Z - shift;
    player.lat = PLAYER_START_LAT;
    aiCars.forEach((ai, i) => {
      ai.z = AI_GRID_Z[i] - shift;
      ai.lat = AI_LANES[i];
      ai.targetLat = AI_LANES[i];
    });
    state.pos = PLAYER_START_POS;
    state.time = 0;
  }
  // story event edge snapshots
  prevPosFrame = PLAYER_START_POS;
  prevRailHit = 0;
  prevNitroActive = false;
  prevNitroLock = false;
  overlay.style.display = 'none';
  // GO! flash is driven deterministically by state.time in updateHUD (0..1.8 s, fading with the start lights); no wall-clock timers
  setHudWarn('GO!', '#7dffa0', '1');
  emit('raceStart', { startS: SEG.startS, endS: SEG.endS, story: SEG.active, time: 0 });
}

function showOverlay(title, sub, opts) {
  const o = opts || {};
  const stats = o.stats && o.stats.length ? o.stats : null;
  if (overlayKicker) overlayKicker.textContent = o.kicker || '';
  overlayTitle.textContent = title;
  overlayTitle.classList.toggle('finish', !!stats);
  overlayTitle.classList.toggle('gold', !!o.gold);
  overlaySub.textContent = sub || '';
  if (overlayStats) {
    overlayStats.style.display = stats ? 'flex' : 'none';
    if (stats) {
      for (let i = 0; i < 3; i++) {
        const s = stats[i];
        if (!s) continue;
        ovK[i].textContent = s.k || '';
        ovV[i].textContent = s.v || '';
        ovS[i].textContent = s.sub || '';
        ovV[i].className = 'ov-v' + (s.cls ? ' ' + s.cls : '') + (String(s.v || '').length > 7 ? ' small' : '');
        ovS[i].className = 'ov-s';
      }
    }
  }
  if (overlayCta) overlayCta.textContent = o.cta || '';
  overlay.style.display = 'flex';
  if (overlayPanel) {
    overlayPanel.classList.remove('anim');
    void overlayPanel.offsetWidth;
    overlayPanel.classList.add('anim');
  }
}

if (state.best > 0) hudBest.textContent = 'BEST ' + fmtTimer(state.best);
else hudBest.textContent = '';

// ------------------------------------------------------------------ minimap (precomputed world-space track plan; zero per-frame allocations)
const MM_PAD = 14;
const MM_STEP = 8;
const MM_N = Math.round(ROAD_RANGE / MM_STEP) + 1;
const mmPX = new Float32Array(MM_N), mmPY = new Float32Array(MM_N);
const MM_V = new Float64Array(AI_TOTAL + 1);   // scratch progress values (0 = player, 1..N = AI)
const MM_RANK = new Int32Array(aiCars.length);
const MM_RANK_COL = ['#ffd21e', '#e8eef6', '#ff9a52', '#8fc4ff'];   // rank 1, 2, 3, rest
const MM_TXT = ['', '1', '2', '3'];
const MM_FONT = '700 7px Bahnschrift, "Segoe UI", sans-serif';
// world bounds of the course (with a margin for the grid behind the line)
let MM_BX0 = 1e9, MM_BX1 = -1e9, MM_BZ0 = 1e9, MM_BZ1 = -1e9;
for (let s = -40; s <= ROAD_RANGE + 20; s += 10) {
  const x = AK.X(s), z = AK.Z(s);
  if (x < MM_BX0) MM_BX0 = x; if (x > MM_BX1) MM_BX1 = x;
  if (z < MM_BZ0) MM_BZ0 = z; if (z > MM_BZ1) MM_BZ1 = z;
}
{
  const w = minimap.width, h = minimap.height;
  const pad = MM_PAD + 6;
  const cx = (MM_BX0 + MM_BX1) / 2, cz = (MM_BZ0 + MM_BZ1) / 2;
  const spanX = Math.max(1, MM_BX1 - MM_BX0), spanZ = Math.max(1, MM_BZ1 - MM_BZ0);
  // tall narrow passes (Akagi/Myogi/Irohazaka) are drawn rotated 90 deg so the minimap uses its landscape canvas
  var mmRot = spanZ > spanX * 1.05;
  var mmMapX, mmMapY;
  if (mmRot) {
    const k = Math.min((w - pad * 2) / spanZ, (h - pad * 2) / spanX);
    mmMapX = (x, z) => w / 2 - (z - cz) * k;
    mmMapY = (x, z) => h / 2 + (x - cx) * k;
  } else {
    const k = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    mmMapX = (x, z) => w / 2 + (x - cx) * k;
    mmMapY = (x, z) => h / 2 + (z - cz) * k;
  }
  for (let i = 0; i < MM_N; i++) {
    const s = i * MM_STEP;
    mmPX[i] = mmMapX(AK.X(s), AK.Z(s));
    mmPY[i] = mmMapY(AK.X(s), AK.Z(s));
  }
}
const mmBgGrad = mmCtx.createLinearGradient(0, 0, 0, minimap.height);
mmBgGrad.addColorStop(0, 'rgba(14,18,26,0.74)');
mmBgGrad.addColorStop(1, 'rgba(6,8,12,0.58)');

function drawMinimap() {
  const w = minimap.width, h = minimap.height;
  const ctx = mmCtx;
  ctx.clearRect(0, 0, w, h);

  // glass panel
  ctx.fillStyle = mmBgGrad;
  ctx.beginPath(); ctx.roundRect(0.75, 0.75, w - 1.5, h - 1.5, 13); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(0.75, 0.75, w - 1.5, h - 1.5, 13); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,210,30,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(14, 1.75); ctx.lineTo(46, 1.75); ctx.stroke();

  const ready = state.phase === 'ready';
  const prog = ready ? 0 : clamp(roadLen(player.z), 0, ROAD_RANGE);
  const fidx = prog / MM_STEP;
  const iFull = Math.floor(fidx);
  const frac = fidx - iFull;

  // track: driven section highlighted in gold, remaining section translucent
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (ready) {
    ctx.strokeStyle = 'rgba(255,210,30,0.92)'; ctx.lineWidth = 3.0;
    ctx.beginPath(); ctx.moveTo(mmPX[0], mmPY[0]);
    for (let i = 1; i < MM_N; i++) ctx.lineTo(mmPX[i], mmPY[i]);
    ctx.stroke();
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3.0;
    ctx.beginPath(); ctx.moveTo(mmPX[0], mmPY[0]);
    for (let i = 1; i < MM_N; i++) ctx.lineTo(mmPX[i], mmPY[i]);
    ctx.stroke();
    const last = iFull < MM_N ? iFull : MM_N - 1;
    ctx.strokeStyle = '#ffd21e'; ctx.lineWidth = 3.0;
    ctx.shadowColor = 'rgba(255,190,40,0.85)'; ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.moveTo(mmPX[0], mmPY[0]);
    for (let i = 1; i <= last; i++) ctx.lineTo(mmPX[i], mmPY[i]);
    if (iFull < MM_N - 1 && frac > 0) {
      ctx.lineTo(mmPX[iFull] + (mmPX[iFull + 1] - mmPX[iFull]) * frac, mmPY[iFull] + (mmPY[iFull + 1] - mmPY[iFull]) * frac);
    }
    ctx.stroke();
    ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
  }

  // start marker
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(mmPX[0], mmPY[0], 2.8, 0, 6.2832); ctx.fill();

  // finish marker: checkered flag square (3x3 cells)
  const fpx = mmPX[MM_N - 1], fpy = mmPY[MM_N - 1];
  const cs = 3, ox = fpx - cs * 1.5, oy = fpy - cs * 1.5;
  ctx.fillStyle = '#f4f6f8'; ctx.fillRect(ox, oy, cs * 3, cs * 3);
  ctx.fillStyle = '#111419';
  for (let cy = 0; cy < 3; cy++) {
    for (let cx = 0; cx < 3; cx++) {
      if (((cx + cy) & 1) === 0) ctx.fillRect(ox + cx * cs, oy + cy * cs, cs, cs);
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1;
  ctx.strokeRect(ox - 0.5, oy - 0.5, cs * 3 + 1, cs * 3 + 1);

  // progress values using the same measure as the race ranking -> rank per AI
  const aiN = aiCars.length;
  MM_V[0] = state.phase === 'finished' ? ROAD_RANGE + 1000 - state.finishTime : roadLen(player.z);
  for (let k = 0; k < aiN; k++) {
    const ai = aiCars[k];
    MM_V[k + 1] = ai.finished ? ROAD_RANGE + 1000 - ai.finishTime : roadLen(ai.z);
  }
  for (let k = 0; k < aiN; k++) {
    const mv = MM_V[k + 1];
    let r = 1;
    for (let j = 0; j < aiN + 1; j++) {
      if (j !== k + 1 && MM_V[j] > mv) r++;
    }
    MM_RANK[k] = r;
  }

  // AI markers: coloured by rank, top 3 carry 1/2/3
  ctx.font = MM_FONT;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let k = 0; k < aiN; k++) {
    const ai = aiCars[k];
    const fa = roadFrame(ai.z);
    const ax = mmMapX(fa.x + fa.rx * ai.lat, fa.z + fa.rz * ai.lat), ay = mmMapY(fa.x + fa.rx * ai.lat, fa.z + fa.rz * ai.lat);
    const r = MM_RANK[k];
    const top = r <= 3;
    ctx.fillStyle = MM_RANK_COL[top ? r - 1 : 3];
    ctx.beginPath(); ctx.arc(ax, ay, top ? 3.9 : 2.3, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = 'rgba(6,8,12,0.85)'; ctx.lineWidth = top ? 1.6 : 1;
    ctx.stroke();
    if (top) {
      ctx.fillStyle = '#0b0e13';
      ctx.fillText(MM_TXT[r], ax, ay + 0.5);
    }
  }

  // player: oriented arrow at the car's actual world position and heading
  if (!ready) {
    const fp = roadFrame(player.z);
    const px = mmMapX(fp.x + fp.rx * player.lat, fp.z + fp.rz * player.lat), py = mmMapY(fp.x + fp.rx * player.lat, fp.z + fp.rz * player.lat);
    const ang = mmRot ? -player.yaw : Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw));
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(6.4, 0); ctx.lineTo(-4.1, 3.9); ctx.lineTo(-2.1, 0); ctx.lineTo(-4.1, -3.9); ctx.closePath();
    ctx.fillStyle = '#ff4133';
    ctx.shadowColor = 'rgba(255,70,50,0.9)'; ctx.shadowBlur = 6;
    ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}

// ------------------------------------------------------------------ simulation
function updateGearRpm(dt) {
  const vAbs = Math.abs(player.v);
  if (player.v < -0.2) {
    // reverse: low-rev map (HUD shows R), no redline scream
    player.gear = 1;
    player.shiftTimer = 0;
    player.rpm = clamp(TUNE.gearRpmMin + 0.30 * clamp(vAbs / TUNE.revMax, 0, 1), 0, 1);
    return;
  }
  const th = TUNE.gearThresholds;
  let g = 1;
  if (player.v >= 0) {
    if (vAbs >= th[4]) g = 6;
    else if (vAbs >= th[3]) g = 5;
    else if (vAbs >= th[2]) g = 4;
    else if (vAbs >= th[1]) g = 3;
    else if (vAbs >= th[0]) g = 2;
  }
  if (g > player.gear) player.shiftTimer = TUNE.shiftTimer;
  else if (g < player.gear) player.shiftTimer = 0;
  player.gear = g;
  const lo = g <= 1 ? 0 : th[g - 2];
  const hi = g >= 6 ? TUNE.topGearVmax : th[g - 1];
  const ratio = clamp((vAbs - lo) / (hi - lo), 0, 1);
  const baseRpm = TUNE.gearRpmMin + TUNE.gearRpmSpan * ratio;
  let rpm = baseRpm;
  if (player.shiftTimer > 0) {
    player.shiftTimer = Math.max(0, player.shiftTimer - dt);
    const t = 1 - player.shiftTimer / TUNE.shiftTimer;
    rpm = lerp(TUNE.shiftRpm, baseRpm, t * t * (3 - 2 * t));
  }
  player.rpm = clamp(rpm, 0, 1);
}

function stepGame(dt) {
  if (state.phase !== 'racing') return;
  if (story.enabled && (story.paused || story.chapterEnded)) return;
  state.time += dt;
  // story event snapshot (player + AI z before any movement); only captured when listeners exist (free mode zero cost)
  const snap = evtCount > 0;
  let snapPlayerZ = 0;
  if (snap) {
    snapPlayerZ = player.z;
    for (let i = 0; i < aiCars.length; i++) prevAiZ[i] = aiCars[i].z;
  }

  // ---------------- inputs & timers
  const forward = !!(keys.KeyW || keys.ArrowUp);
  const back = !!(keys.KeyS || keys.ArrowDown);
  const left = !!(keys.KeyA || keys.ArrowLeft);
  const right = !!(keys.KeyD || keys.ArrowRight);
  const nitroKey = !!(keys.ShiftLeft || keys.ShiftRight);
  player.handbrake = !!keys.Space;
  if (player.hitCool > 0) player.hitCool = Math.max(0, player.hitCool - dt);
  if (player.railCool > 0) player.railCool = Math.max(0, player.railCool - dt);
  if (player.railPeelT > 0) player.railPeelT = Math.max(0, player.railPeelT - dt);
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 2.2);
  const wasRailContact = state.railContact;   // rail contact from the previous step (offroad drag vs scrape drag)
  if (wasRailContact) player.railOffT = 0; else player.railOffT += dt;   // time spent off the rail (re-hit debounce)
  state.railContact = false;

  // ---------------- brake / reverse state machine -> pedal targets
  let thrTarget = 0, brkTarget = 0;
  let revMode = player.reversing;
  if (revMode) {
    if (forward) {
      // backing up + W: brake to a stop first, then pull forward
      brkTarget = 1;
      player.revHold = 0;
      if (player.v >= -0.15) { revMode = false; brkTarget = 0; thrTarget = 1; }
    } else if (back) {
      player.revHold = 0;
    } else if (player.v > -0.4) {
      revMode = false;
      if (player.v < 0) brkTarget = 0.5;
    }
  } else if (back) {
    if (player.v > 0.4) {
      brkTarget = 1;                      // S while rolling forward = brake
      player.revHold = 0;
    } else if (player.v < -0.4) {
      if (forward) brkTarget = 1; else revMode = true;
    } else if (forward) {
      thrTarget = 1;
      player.revHold = 0;
    } else {
      // S held at a standstill: engage reverse after a short hold
      player.revHold += dt;
      brkTarget = 1;
      if (player.revHold >= TUNE.revHoldTime) { revMode = true; player.revHold = 0; }
    }
  } else {
    player.revHold = 0;
    if (forward) {
      if (player.v < -0.2) brkTarget = 1; else thrTarget = 1;
    }
  }
  player.reversing = revMode;

  // exponential pedal smoothing (throttle is never locked by the handbrake: W+Space keeps power for slides)
  player.throttle += (thrTarget - player.throttle) * (1 - Math.exp(-TUNE.throttleK * dt));
  player.brake += (brkTarget - player.brake) * (1 - Math.exp(-TUNE.brakeK * dt));

  // ---------------- nitro: continuous nitroPower blends thrust and vmax
  // when the tank runs dry it locks out; it re-arms only after Shift is released with at least nitroArm in the tank
  // (holding Shift on an empty tank trickle-charges without periodic re-ignition bursts)
  if (player.nitro <= 0.02) player.nitroLock = true;
  else if (!nitroKey && player.nitro >= TUNE.nitroArm) player.nitroLock = false;
  const wantNitro = nitroKey && !player.nitroLock && player.nitro > 0.02 && player.v > TUNE.nitroMinV && !player.reversing;
  const kNitro = wantNitro ? TUNE.nitroUpK : TUNE.nitroDownK;
  player.nitroPower += ((wantNitro ? 1 : 0) - player.nitroPower) * (1 - Math.exp(-kNitro * dt));
  if (player.nitroPower < 0.0005) player.nitroPower = 0;
  player.nitroActive = player.nitroPower > 0.08 && !player.nitroLock;
  if (wantNitro) player.nitro = Math.max(0, player.nitro - dt * TUNE.nitroConsume);
  else player.nitro = Math.min(1, player.nitro + dt * TUNE.nitroRegen);

  // ---------------- longitudinal physics
  const wasOffroad = player.offroad;
  if (player.reversing) {
    if (back && !forward) {
      if (player.v > -TUNE.revMax) {
        player.v -= TUNE.revAccel * dt;
        if (player.v < -TUNE.revMax) player.v = -TUNE.revMax;
      }
    } else if (forward) {
      player.v += TUNE.brakeDecel * dt;
      if (player.v > 0) player.v = 0;
    } else if (player.v < 0) {
      player.v = Math.min(0, player.v + 2.5 * dt);
    }
  } else if (player.v >= 0) {
    const v = player.v;
    const vmax = Math.min(TUNE.maxSpeed * 1.22, TUNE.maxSpeed + (TUNE.nitroSpeed - TUNE.maxSpeed) * player.nitroPower);
    const traction = TUNE.tractionBase + TUNE.tractionSpan * smoothstep(0, TUNE.tractionSpanV, v);
    let drive = player.throttle * (TUNE.accel + (TUNE.accelNitro - TUNE.accel) * player.nitroPower) * traction
      * clamp((vmax + TUNE.vmaxSoftLead - v) / TUNE.vmaxSoftWindow, 0, 1)
      * (player.handbrake ? TUNE.hbDrive : 1);
    // handbrake never accelerates: cap drive at what drag + handbrake decel will cancel (even with nitro)
    if (player.handbrake) drive = Math.min(drive, TUNE.hbDecel + v * v * TUNE.drag + TUNE.rollRes);
    if (wasRailContact) drive *= 0.3;   // scraping the rail kills most traction: full throttle must slow down, never accelerate along the wall
    let acc = drive - player.brake * TUNE.brakeDecel - v * v * TUNE.drag - TUNE.rollRes
      - (1 - player.throttle) * (1 - player.brake) * TUNE.engineBrake;
    if (player.handbrake) acc -= TUNE.hbDecel;
    // offroad drag only while actually on the shoulder (not while pinned to the guardrail); riding the rail scrubs speed gently
    if (wasOffroad && !wasRailContact) {
      const offCap = player.throttle > 0.5 ? TUNE.offroadDragCap : TUNE.offroadDragCap / 3;
      acc -= Math.min(v * TUNE.offroadDrag, offCap);
    }
    if (wasRailContact) acc -= Math.min(v * TUNE.railScrapeDrag, TUNE.railScrapeDragCap);
    const nv = v + acc * dt;
    player.v = nv > 0 ? nv : 0;
  } else {
    // rolling backwards outside reverse mode: settle to zero, throttle pulls away forward
    let acc = player.throttle * TUNE.accel;
    if (player.brake > 0.05) acc += player.brake * TUNE.brakeDecel * 0.8;
    if (player.throttle < 0.05) acc -= TUNE.engineBrake;
    let nv = player.v + acc * dt;
    if (nv > 0 && player.throttle < 0.02) nv = 0;
    player.v = nv;
    if (Math.abs(player.v) < 0.02 && player.throttle < 0.02) player.v = 0;
  }
  if (player.v > TUNE.vHardCap) player.v = TUNE.vHardCap;
  if (player.reversing && player.v < 0 && player.z > TUNE.revLimit) {
    player.z = TUNE.revLimit;              // end of the run-off behind the grid
    player.v = 0;
  }

  // ---------------- steering & lateral grip (speed-sensitive, handbrake drift)
  const steerIn = (right ? 1 : 0) - (left ? 1 : 0);
  const steerK = steerIn !== 0 ? TUNE.steerK : TUNE.steerReturnK;
  player.steer += (steerIn - player.steer) * (1 - Math.exp(-steerK * dt));
  const speedAbs = Math.abs(player.v);
  const speedFactor = clamp(speedAbs / TUNE.latSpeedRef, 0, 1);
  const slideDir = Math.sign(player.latV) || Math.sign(player.steer) || 0;
  const counterSteer = slideDir !== 0 && player.steer * slideDir < -0.12;
  // handbrake slide memory: ramps in immediately, fades after release so grip returns progressively (not a snap)
  if (player.handbrake) player.hbSlide = 1;
  else {
    player.hbSlide *= Math.exp(-TUNE.driftRegripK * dt);
    if (player.hbSlide < 0.01) player.hbSlide = 0;
  }
  const slideG = clamp(player.hbSlide || 0, 0, 1);
  let latAccel, latDamp, latCap;
  if (player.handbrake) {
    // rear grip drops: the slide builds smoothly, lasts longer and counter-steering catches it
    latAccel = TUNE.latAccel * TUNE.hbLatAccelMul * speedFactor * (counterSteer ? 1.3 : 1);
    latDamp = TUNE.hbLatDamp * (counterSteer ? 1.6 : 1);
    latCap = TUNE.hbLatSpeed + 2.5 * clamp(player.drift, 0, 1);
  } else {
    latAccel = TUNE.latAccel * speedFactor / (1 + Math.max(0, speedAbs - TUNE.hiSteerFrom) * TUNE.hiSteerFalloff)
      * (counterSteer ? 1.3 : 1);
    latDamp = lerp(TUNE.latDamp, TUNE.hbLatDamp * 1.15, slideG);
    latCap = lerp(
      lerp(TUNE.latSpeedLow, TUNE.latSpeedHigh, clamp((speedAbs - TUNE.latSpeedHiFrom) / TUNE.latSpeedHiSpan, 0, 1)),
      TUNE.hbLatSpeed * 0.9,
      slideG,
    );
  }
  // steering thrust + road-curvature centrifugal term: in a bend the car is carried toward the outside (-v|v|*kappa)
  // until steering counters it, so corners demand continuous steering input; reverse flips the sign with travel direction
  const curveAccel = -player.v * speedAbs * roadCurv(player.z) * TUNE.curveGrip;
  const steerMove = player.v < -0.5 ? -player.steer : player.steer;   // reversing flips steering direction
  player.latV += (steerMove * latAccel + curveAccel) * dt;
  player.latV *= Math.exp(-latDamp * dt);
  if (wasOffroad && !wasRailContact) {
    // rough-shoulder lateral scrub, unless a post-rail peel is already carrying the car back toward the road center
    if (!(player.railPeelT > 0 && player.latV * (player.lat > 0 ? 1 : -1) < 0)) player.latV *= Math.exp(-TUNE.offroadLatDamp * dt);
  }
  player.latV = clamp(player.latV, -latCap, latCap);
  player.lat += player.latV * dt;

  // ---------------- guardrail: clamp lat, scrub only the into-wall component (no bounce), pulse feedback on scrapes
  // lateral clearance shrinks with yaw (drifting sideways swings the nose/tail toward the rail)
  const yawEst = driftVisualYaw(player, speedAbs);   // 护栏判定与视觉车头共用同一套偏角，不再隔空撞栏/穿模
  const railClear = Math.max(4.3, 6.86 - (Math.abs(Math.sin(yawEst)) * CAR_HALF_L + Math.abs(Math.cos(yawEst)) * CAR_HALF_W));
  if (Math.abs(player.lat) > railClear) {
    const side = player.lat > 0 ? 1 : -1;
    player.lat = clamp(player.lat, -railClear, railClear);
    const intoWall = player.latV * side;
    if (intoWall > 0) {
      // scrape / impact feedback: sparks (railHit + hitFx), shake and a small speed loss for anything above the light-touch threshold
      if (intoWall > TUNE.railHitMin && player.railCool <= 0 && !wasRailContact && player.railOffT >= 0.4) {
        player.railOffT = 0;
        state.shake = Math.max(state.shake, TUNE.railKick);
        player.v *= (1 - TUNE.railLoss);
        state.railHit++;
        const hf = player.hitFx;
        hf.seq++; hf.kind = 1; hf.side = side;
        hf.strength = clamp(intoWall / 10, 0.55, 1.0); hf.time = state.time;
        player.railCool = TUNE.railCool;
        emit('railHit', { count: state.railHit, time: state.time, s: roadLen(player.z), side, strength: hf.strength });
      }
      player.latV *= TUNE.railLatDamp;     // scrub the into-wall component along the barrier
    }
    // peeling assist: while the wheel is not held into the barrier (straightened / counter-steered),
    // guide the car back toward the road center; inward latV is never scrubbed so it can leave immediately
    player.railPeelT = TUNE.railPeelTime;
    if (player.steer * side < TUNE.peelSteerMax) player.latV -= side * TUNE.railPeel * speedFactor * dt;
    state.railContact = true;
    state.railSide = side;
  } else if (Math.abs(player.lat) > ROAD_HALF) {
    // just left the rail (within railPeelTime): keep peeling back onto the asphalt unless steering into the edge again
    if (player.railPeelT > 0) {
      const side = player.lat > 0 ? 1 : -1;
      if (player.steer * side < TUNE.peelSteerMax) player.latV -= side * TUNE.railPeel * speedFactor * dt;
    }
  } else {
    player.railPeelT = 0;                  // back on the asphalt: any pending peel is finished
  }
  player.offroad = Math.abs(player.lat) > ROAD_HALF;

  // ---------------- drift state: handbrake or genuine rear-end slide builds drift, releasing decays it
  const slipActive = Math.abs(player.latV) > TUNE.driftSlipOn && Math.abs(player.steer) > TUNE.driftSteerMin;
  const hbSlideOn = player.handbrake && player.v > 0 && Math.abs(player.latV) > 1.2;   // straight handbrake = no drift meter
  const driftCond = player.v > 0 && speedAbs > TUNE.driftMinV && (hbSlideOn || slipActive);
  let driftTarget = 0;
  if (driftCond) {
    const depth = clamp((Math.abs(player.latV) - 4.5) / 4, 0, 1);
    const latGain = clamp(Math.abs(player.latV) / 2.5, 0, 1);
    driftTarget = (0.15 + 0.45 * Math.min(1, Math.abs(player.steer)) + 0.40 * depth) * latGain;
    if (counterSteer) driftTarget *= 0.55;
  }
  if (driftTarget > player.drift) player.drift += (driftTarget - player.drift) * (1 - Math.exp(-TUNE.driftUpK * dt));
  else player.drift += (driftTarget - player.drift) * (1 - Math.exp(-TUNE.driftDownK * dt));
  if (driftTarget === 0 && player.drift < 0.02) player.drift = 0;
  player.drift = clamp(player.drift, 0, 1);

  // ---------------- move & gearbox
  player.z -= player.v * dt;
  updateGearRpm(dt);

  // ---------------- top speed + split times (25% / 50% / 75% of the course)
  if (player.v > state.topSpeed) state.topSpeed = player.v;
  const splitProg = roadLen(player.z);
  for (let si = 0; si < 3; si++) {
    const splitS = ROAD_RANGE * SPLITS[si];
    // story segments only write/emit splits strictly after the chapter start and not past the chapter end
    const okSeg = !SEG.active || (splitS > SEG.startS && splitS <= SEG.endS);
    if (state.splits[si] === 0 && splitProg >= splitS && okSeg) {
      state.splits[si] = state.time;
      if (!SEG.active) {
        const bs = state.best > 0 && state.bestSplits ? state.bestSplits : null;
        if (bs && bs[si] > 0) {
          const d = state.time - bs[si];
          if (d < -0.005) showToast('-' + Math.abs(d).toFixed(2), 'good');
          else if (d > 0.005) showToast('+' + d.toFixed(2), 'bad');
          else showToast('0.00', 'gold');
        }
      }
      // state.pos here is the previous frame's rank; the story engine formats against live state on onTick
      emit('split', { index: si, s: splitS, time: state.time, pos: state.pos, railHit: state.railHit });
    }
  }

  // ================= AI opponents: racing line, overtake / yield, speed profile
  const aiN = aiCars.length;
  for (let k = 0; k < aiN; k++) {
    const ai = aiCars[k];
    const drv = ai.drv;
    const corridor = drv.corridor;
    const passOffset = drv.passOffset;
    const yieldClosing = AI_TUNE.yieldClosing / Math.max(0.2, drv.yieldBias);   // bigger yieldBias = yields to smaller closing speeds (more yielding)

    // ---- lateral target: race line + bias, persistent pass, side-by-side guard, or yield
    let target = clamp(aiLine(ai.z, drv) + drv.bias, -AI_TUNE.lineTotalClamp, AI_TUNE.lineTotalClamp);
    let blocked = false;

    // nearest car ahead within corridor; look-ahead stretches with closing speed (12m minimum)
    let obsIdx = -2, obsLat = 0, bestAheadDz = 1e9;
    let slowIdx = -2, slowLat = 0, bestSlowDz = 1e9;
    const pDzA = ai.z - player.z;
    const pClosing = ai.v - player.v;
    const pLook = Math.min(AI_TUNE.lookFar, AI_TUNE.look + (pClosing > 0 ? pClosing * AI_TUNE.lookLead : 0));
    if (pDzA > 0 && pDzA < pLook) {
      const pdl = Math.abs(player.lat - ai.lat);
      if (pDzA < AI_TUNE.blockDist && pdl < corridor) blocked = true;
      if (pdl < corridor) { obsIdx = -1; obsLat = player.lat; bestAheadDz = pDzA; }
      if (pClosing > AI_TUNE.slowClosing && pdl < AI_TUNE.slowCorridor && pDzA < bestSlowDz) { slowIdx = -1; slowLat = player.lat; bestSlowDz = pDzA; }
    }
    for (let j = 0; j < aiN; j++) {
      if (j === k) continue;
      const o = aiCars[j];
      const dza = ai.z - o.z;
      if (dza <= 0) continue;
      const odl = Math.abs(o.lat - ai.lat);
      if (dza < AI_TUNE.blockDist && odl < corridor) blocked = true;
      const jClosing = ai.v - o.v;
      const jLook = Math.min(AI_TUNE.lookFar, AI_TUNE.look + (jClosing > 0 ? jClosing * AI_TUNE.lookLead : 0));
      if (dza < jLook) {
        if (odl < corridor && dza < bestAheadDz) { bestAheadDz = dza; obsLat = o.lat; obsIdx = j; }
        if (jClosing > AI_TUNE.slowClosing && odl < AI_TUNE.slowCorridor && dza < bestSlowDz) { slowIdx = j; slowLat = o.lat; bestSlowDz = dza; }
      }
    }

    // a much slower car right ahead (e.g. a stopped player) overrides any other pass / side-by-side plan
    if (slowIdx !== -2) {
      if (ai.passTarget !== slowIdx) { ai.passSide = 0; ai.passTarget = -2; }
      obsIdx = slowIdx; obsLat = slowLat;
    }

    // an active pass ends once the car we were passing is safely behind us (or has pulled out of our look-ahead window)
    if (ai.passSide !== 0) {
      let passDone = true;
      if (ai.passTarget === -1) {
        const dzT = ai.z - player.z, clT = ai.v - player.v;
        const lookT = Math.min(AI_TUNE.lookFar, AI_TUNE.look + (clT > 0 ? clT * AI_TUNE.lookLead : 0));
        passDone = player.z > ai.z + AI_TUNE.passClear || dzT > lookT;
      } else if (ai.passTarget >= 0 && ai.passTarget < aiN) {
        const pt = aiCars[ai.passTarget];
        const dzT = ai.z - pt.z, clT = ai.v - pt.v;
        const lookT = Math.min(AI_TUNE.lookFar, AI_TUNE.look + (clT > 0 ? clT * AI_TUNE.lookLead : 0));
        passDone = pt.z > ai.z + AI_TUNE.passClear || dzT > lookT;
      }
      if (passDone) { ai.passSide = 0; ai.passTarget = -2; }
    }

    if (ai.passSide !== 0) {
      // hold the passing lane (offset from the car being passed) until clear
      const olat = ai.passTarget === -1 ? player.lat : aiCars[ai.passTarget].lat;
      const oz = ai.passTarget === -1 ? player.z : aiCars[ai.passTarget].z;
      let lane = olat + ai.passSide * passOffset;
      if (lane > AI_TUNE.latMax || lane < -AI_TUNE.latMax) {
        const cl = clamp(lane, -AI_TUNE.latMax, AI_TUNE.latMax);
        // hold the clamped lane while it still clears the car; never cut across a car alongside / close ahead
        if (Math.abs(cl - olat) >= corridor - 0.1 || ai.z - oz <= 8.0) lane = cl;
        else { ai.passSide = -ai.passSide; lane = olat + ai.passSide * passOffset; }
      }
      target = clamp(lane, -AI_TUNE.latMax, AI_TUNE.latMax);
    } else if (obsIdx !== -2) {
      // pick a side away from the obstacle; prefer whichever side has a clear lane
      const dl = ai.lat - obsLat;
      const pref = dl > 1e-4 ? 1 : (dl < -1e-4 ? -1 : ai.prefSide);
      const obsZ = obsIdx === -1 ? player.z : aiCars[obsIdx].z;
      const obsFar = ai.z - obsZ > 8.0;   // only swap to the other side while the obstacle is still well ahead
      let chosenSide = 0;
      for (let t = 0; t < 2; t++) {
        if (t === 1 && !obsFar) break;
        const s = t === 0 ? pref : -pref;
        const lane = obsLat + s * passOffset;
        if (lane > AI_TUNE.latMax || lane < -AI_TUNE.latMax) continue;
        let laneClear = true;
        if (obsIdx !== -1 && Math.abs(player.lat - lane) < 2.4 && player.z < ai.z + 3.0 && player.z > ai.z - 14.0) laneClear = false;
        if (laneClear) {
          for (let j = 0; j < aiN; j++) {
            if (j === k || j === obsIdx) continue;
            const o = aiCars[j];
            const oLatT = o.targetLat !== undefined ? o.targetLat : o.lat;
            if (Math.abs(oLatT - lane) < 2.4 && o.z < ai.z + 3.0 && o.z > ai.z - 14.0) { laneClear = false; break; }
          }
        }
        if (laneClear) { chosenSide = s; break; }
      }
      // no clean lane found: if the obstacle is still far ahead, hold the line and wait for a gap;
      // if it is close / alongside, still take the side away from it (never cut across it)
      if (chosenSide === 0 && !obsFar) chosenSide = pref;
      if (chosenSide !== 0) {
        ai.passSide = chosenSide; ai.passTarget = obsIdx;
        target = clamp(obsLat + chosenSide * passOffset, -AI_TUNE.latMax, AI_TUNE.latMax);
      }
    } else {
      // side-by-side guard: keep lateral clearance from any car alongside until the pass is decided
      let sideIdx = -2, sideLat = 0, sidePref = 0, sideAbsDz = AI_TUNE.sideDz, sideIsPlayer = false;
      const pDzS = ai.z - player.z;
      const pAbsS = pDzS < 0 ? -pDzS : pDzS;
      if (pAbsS < sideAbsDz && Math.abs(player.lat - ai.lat) < AI_TUNE.sideCorridor) {
        sideIdx = -1; sideLat = player.lat; sideAbsDz = pAbsS; sideIsPlayer = true;
      }
      for (let j = 0; j < aiN; j++) {
        if (j === k) continue;
        const o = aiCars[j];
        const dzs = ai.z - o.z;
        const adz = dzs < 0 ? -dzs : dzs;
        if (adz < sideAbsDz && Math.abs(o.lat - ai.lat) < AI_TUNE.sideCorridor) {
          sideIdx = j; sideLat = o.lat; sideAbsDz = adz; sidePref = o.prefSide; sideIsPlayer = false;
        }
      }
      if (sideIdx !== -2) {
        const dl = ai.lat - sideLat;
        let side;
        if (dl > 1e-4) side = 1;
        else if (dl < -1e-4) side = -1;
        else if (sideIsPlayer) side = ai.prefSide;
        else side = (ai.z < aiCars[sideIdx].z) ? -sidePref : ai.prefSide;
        let passLat = sideLat + side * passOffset;
        if (passLat > AI_TUNE.latMax) { side = -side; passLat = sideLat + side * passOffset; }
        if (passLat < -AI_TUNE.latMax) { side = -side; passLat = sideLat + side * passOffset; }
        target = clamp(passLat, -AI_TUNE.latMax, AI_TUNE.latMax);
      } else {
        // yield to a faster car closing from behind (player or another AI); look-ahead grows with closing speed
        let threatFound = false, threatLat = 0, threatPref = 0, threatIsPlayer = false, bestBehindDz = 1e9;
        const pDzB = player.z - ai.z;
        const pCloseB = player.v - ai.v;
        const pYLook = Math.min(AI_TUNE.yieldFar, AI_TUNE.yieldLook + (pCloseB > 0 ? pCloseB * AI_TUNE.yieldLead : 0));
        const pNearContact = pDzB > 0 && pDzB < 7.5 && pCloseB > 0.3 && Math.abs(player.lat - ai.lat) < 2.0;
        if (pDzB > 0 && pDzB < pYLook && (pCloseB > yieldClosing || pNearContact) && Math.abs(player.lat - ai.lat) < corridor) {
          threatFound = true; threatLat = player.lat; threatIsPlayer = true; bestBehindDz = pDzB;
        }
        for (let j = 0; j < aiN; j++) {
          if (j === k) continue;
          const o = aiCars[j];
          const dzb = o.z - ai.z;
          const closeB = o.v - ai.v;
          if (dzb > 0 && dzb < bestBehindDz && closeB > yieldClosing && Math.abs(o.lat - ai.lat) < corridor) {
            if (dzb < Math.min(AI_TUNE.yieldFar, AI_TUNE.yieldLook + closeB * AI_TUNE.yieldLead)) {
              bestBehindDz = dzb; threatLat = o.lat; threatPref = o.prefSide; threatIsPlayer = false; threatFound = true;
            }
          }
        }
        if (threatFound) {
          const dl = ai.lat - threatLat;
          let side = dl > 1e-4 ? 1 : (dl < -1e-4 ? -1 : (threatIsPlayer ? ai.prefSide : -threatPref));
          let passLat = threatLat + side * passOffset;
          if (passLat > AI_TUNE.latMax) { side = -side; passLat = threatLat + side * passOffset; }
          if (passLat < -AI_TUNE.latMax) { side = -side; passLat = threatLat + side * passOffset; }
          target = clamp(passLat, -AI_TUNE.latMax, AI_TUNE.latMax);
        }
      }
    }

    // after a contact the car keeps a wide berth from the player for a moment (no cutting straight back across)
    if (ai.avoidT > 0) {
      ai.avoidT = Math.max(0, ai.avoidT - dt);
      if (Math.abs(player.z - ai.z) < 14) target = clamp(player.lat + (ai.avoidSide || 1) * 3.0, -AI_TUNE.latMax, AI_TUNE.latMax);
    }

    // ---- lateral motion: at most 3.5 m/s toward the target
    const desiredLatV = clamp((target - ai.lat) * AI_TUNE.latGain, -AI_TUNE.latSpeed, AI_TUNE.latSpeed);
    const prevLatV = ai.latV;
    ai.latV += (desiredLatV - ai.latV) * (1 - Math.exp(-AI_TUNE.latResp * dt));
    ai.lat += ai.latV * dt;
    if (ai.lat > AI_TUNE.latHard) { ai.lat = AI_TUNE.latHard; if (ai.latV > 0) ai.latV = 0; }
    else if (ai.lat < -AI_TUNE.latHard) { ai.lat = -AI_TUNE.latHard; if (ai.latV < 0) ai.latV = 0; }
    ai.accelLat += ((ai.latV - prevLatV) / dt - ai.accelLat) * (1 - Math.exp(-10 * dt));
    ai.targetLat = target;
    if (ai.slip !== 0) {
      ai.slip *= Math.exp(-3.2 * dt);
      if (Math.abs(ai.slip) < 0.002) ai.slip = 0;
    }

    // ---- speed profile: launch ramp, corner slowdown, gentle rubber band, coast after finish
    if (ai.finished) {
      ai.v += (AI_TUNE.coastSpeed - ai.v) * (1 - Math.exp(-AI_TUNE.coastK * dt));
      if (ai.v < 0.05) ai.v = 0;
    } else {
      // rubber band + relative-to-player catch-up
      const gapP = player.z - ai.z;   // >0: AI ahead of player (player behind); <0: AI behind player (player leads)
      let rb = 1, relK = 0;
      if (gapP > 0) rb = 1 - AI_TUNE.rubberSlow;
      else if (gapP < 0) {
        relK = clamp(-gapP / AI_TUNE.rubberRange, 0, 1);
        rb = 1 + AI_TUNE.rubberFast * relK;
      }
      const launch = smoothstep(0, drv.launchRamp, state.time);
      let vTarget = drv.vmax * rb * launch;
      // deterministic form wobble applies to straight-line pace only (corner cap below must stay exact)
      vTarget *= 1 + drv.wobble * Math.sin(state.time * drv.wobbleF + ai.index * 1.7) * smoothstep(2, 9, state.time);
      const vCorner = cornerSpeedAtArr(ai.csV, ai.z);
      if (vCorner < vTarget) vTarget = vCorner;
      if (relK > 0 && player.v > 0) {
        // relative pace floor: ties a chasing AI's target speed to the player's actual speed (bounded)
        // just after being passed (relK~0): 1-relDrop of player.v; 25m+ behind (relK=1): 1+relGain of player.v
        const relTarget = player.v * (1 - AI_TUNE.relDrop + (AI_TUNE.relDrop + AI_TUNE.relGain) * relK);
        if (relTarget > vTarget) vTarget = relTarget;
      }
      if (blocked) vTarget *= AI_TUNE.blockFactor;
      ai.v += (vTarget - ai.v) * (1 - Math.exp(-drv.accelK * dt));
      if (ai.v < 0) ai.v = 0;
    }
    ai.z -= ai.v * dt;
    if (!ai.finished && ai.z <= FINISH_Z) { ai.finished = true; ai.finishTime = state.time; }
  }

  // ================= player <-> AI contact (deterministic push direction)
  if (player.hitCool <= 0) {
    for (let k = 0; k < aiN; k++) {
      const ai = aiCars[k];
      const dz = Math.abs(ai.z - player.z);
      const dl = Math.abs(ai.lat - player.lat);
      if (dz < CONTACT_L && dl < CONTACT_W) {
        // contact: small positional correction + velocity change; rear-end (same lane) never gets a sideways kick
        const latDiff = player.lat - ai.lat;
        const straight = Math.abs(latDiff) <= 0.6;       // directly behind/ahead in the same lane (no sideways kick)
        const side = straight ? (Math.sign(player.steer) || (player.lat >= 0 ? 1 : -1)) : Math.sign(latDiff);
        const ov = CONTACT_W - dl, ovL = CONTACT_L - dz;
        const sep = straight ? 0 : Math.min(ov * 0.45 + 0.06, 0.35);
        const sepZ = Math.min(ovL * 0.55 + 0.05, 0.8);
        if (sep > 0) { player.lat = clamp(player.lat + side * sep, -railClear, railClear); ai.lat -= side * sep; }
        // longitudinal: whoever is behind is pushed back (slows), front car nudged forward
        const behindPlayer = player.z > ai.z;
        if (behindPlayer) { player.z += sepZ; player.v *= straight ? 0.94 : 0.90; ai.v *= 0.96; }
        else { ai.z -= sepZ; ai.v *= 0.90; player.v *= straight ? 0.94 : 0.96; }
        if (behindPlayer) {
          // rear-ended: the car ahead immediately opens a lane and holds it for a while
          const sideAI = Math.sign(ai.lat - player.lat) || ai.prefSide || 1;
          ai.targetLat = clamp(ai.lat + sideAI * 2.6, -AI_TUNE.latMax, AI_TUNE.latMax);
          ai.latV = sideAI * 4.2;
          ai.avoidT = 1.6; ai.avoidSide = sideAI;
        }
        if (!straight) {
          player.latV = side * Math.max(2.2, Math.abs(player.latV) * 0.5);
          ai.latV = -side * 1.8;
          ai.slip = clamp(ai.slip - side * 0.16, -0.30, 0.30);
        }
        state.shake = Math.max(state.shake, straight ? 0.35 : 0.45);
        state.crashHit++;
        const hf = player.hitFx;
        hf.seq++; hf.kind = 2; hf.side = side; hf.strength = 1.0; hf.time = state.time;
        player.hitCool = 0.35;
        break;
      }
    }
  }

  // ================= hard anti-overlap: no two bodies may intersect.
  // Symmetric position-based relaxation (both cars share the correction, so chains never oscillate):
  // resolve along whichever axis needs the smaller move - laterally within the road, or longitudinally.
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    const sepPair = (A, B, aIsPlayer) => {
      // A, B: {z, lat} objects (player or ai). B behind A when B.z > A.z.
      let dzS = B.z - A.z, dlS = B.lat - A.lat;
      const dz = Math.abs(dzS), dl = Math.abs(dlS);
      if (dz >= SEP_Z || dl >= SEP_W) return;
      moved = true;
      const pW = SEP_W - dl, pZ = SEP_Z - dz;
      if (pW <= pZ) {
        let side = dlS > 1e-4 ? 1 : (dlS < -1e-4 ? -1 : ((A.prefSide || B.prefSide) || 1));
        // per-pass cap + 4 passes: at most ~0.16 m per car per frame, converges over frames instead of teleporting
        const aLim = A === player ? railClear : AI_TUNE.latHard;
        const bLim = B === player ? railClear : AI_TUNE.latHard;
        const m = Math.min(pW * 0.5, 0.04);
        A.lat = clamp(A.lat - side * m, -aLim, aLim);
        B.lat = clamp(B.lat + side * m, -bLim, bLim);
      } else {
        // separate along z: front car (smaller z) nudged forward, rear car pushed back
        const front = dzS > 0 ? A : B, rear = dzS > 0 ? B : A;
        rear.z += pZ;
      }
    };
    for (let k = 0; k < aiN; k++) {
      sepPair(aiCars[k], player, false);
      for (let j = k + 1; j < aiN; j++) sepPair(aiCars[k], aiCars[j], false);
    }
    if (!moved) break;
  }

  // ================= ranking & finish
  const prog = (c) => (c.finished ? ROAD_RANGE + 1000 - c.finishTime : roadLen(c.z));
  const myProg = roadLen(player.z);
  let ahead = 0;
  for (let k = 0; k < aiN; k++) if (prog(aiCars[k]) > myProg) ahead++;
  state.pos = ahead + 1;

  // story events after the ranking update (prevPos/pos span the frame; prevAiZ was captured at step entry)
  if (state.pos !== prevPosFrame) {
    emit('positionChange', { prevPos: prevPosFrame, pos: state.pos, time: state.time, s: myProg });
  }
  if (snap) {
    for (let i = 0; i < aiN; i++) {
      const ai = aiCars[i];
      if (prevAiZ[i] < snapPlayerZ && player.z < ai.z) {
        emit('overtake', { aiIndex: i, name: ai.name, prevPos: prevPosFrame, pos: state.pos, time: state.time, s: myProg, playerZ: player.z, aiZ: ai.z });
      } else if (prevAiZ[i] > snapPlayerZ && ai.z < player.z) {
        emit('overtaken', { aiIndex: i, name: ai.name, prevPos: prevPosFrame, pos: state.pos, time: state.time, s: myProg, playerZ: player.z, aiZ: ai.z });
      }
    }
  }
  prevPosFrame = state.pos;

  const rf = roadFrame(player.z);
  player.yaw = rf.yaw + driftVisualYaw(player, Math.abs(player.v));

  // story mode: short chapter arrival at SEG.endS stops the step here without reusing phase='finished'.
  // Arrival takes priority over the void check: the engine consumes this finish event inside storyStep first.
  if (SEG.active && !story.chapterEnded && SEG.endS < ROAD_RANGE && roadLen(player.z) >= SEG.endS) {
    story.chapterEnded = true;
    prevRailHit = state.railHit; prevNitroActive = player.nitroActive; prevNitroLock = player.nitroLock;
    emit('finish', makeFinishPayload('segment', SEG.endS, 0));
    storyStep(dt, true);
    return;
  }

  if (player.z <= FINISH_Z) {
    if (SEG.active) {
      // story full-course chapter: set phase/finishTime and clean toasts, but skip best records, SPLITS_KEY and showOverlay
      state.phase = 'finished';
      state.finishTime = state.time;
      if (hudToast) hudToast.className = '';
      if (hudPosPop) hudPosPop.className = '';
      emit('finish', makeFinishPayload('finish', SEG.endS, state.finishTime));
    } else {
    state.phase = 'finished';
    state.finishTime = state.time;
    const prevBest = state.best;
    const isBest = prevBest === 0 || state.finishTime < prevBest;
    const deltaPrev = prevBest > 0 ? state.finishTime - prevBest : 0;
    if (isBest) {
      state.best = state.finishTime;
      localStorage.setItem(BEST_KEY, String(state.best));
      hudBest.textContent = 'BEST ' + fmtTimer(state.best);
      const sp = state.splits;
      if (sp[0] > 0 && sp[1] > 0 && sp[2] > 0) {
        state.bestSplits = [sp[0], sp[1], sp[2]];
        try { localStorage.setItem(SPLITS_KEY, JSON.stringify(state.bestSplits)); } catch (err) { /* ignore storage errors */ }
      }
    }
    const place = state.pos;
    const deltaTxt = isBest
      ? (prevBest > 0 ? '-' + Math.abs(deltaPrev).toFixed(2) : 'NEW BEST!')
      : '+' + deltaPrev.toFixed(2);
    const deltaSub = isBest
      ? (prevBest > 0 ? 'NEW BEST!' : '首次完赛')
      : 'BEST ' + fmtTimer(state.best);
    const subTxt = isBest
      ? (prevBest > 0 ? '刷新个人最佳 ' + deltaTxt + ' 秒' : '首次完赛 · 创下个人最佳')
      : '距个人最佳 +' + deltaPrev.toFixed(2) + ' 秒';
    // clear transient racing toasts so the result screen reads cleanly
    if (hudToast) hudToast.className = '';
    if (hudPosPop) hudPosPop.className = '';
    const flavorSub = TRACK_FLAVOR ? subTxt + '　—　' + TRACK_FLAVOR.finishWho + '：「' + TRACK_FLAVOR.finish + '」' : subTxt;
    showOverlay(`FINISH 第 ${place} 名 / ${AI_TOTAL}`, flavorSub, {
      kicker: 'RACE COMPLETE · ' + TRACK.en,
      cta: 'ENTER / R 再来一局',
      gold: place === 1,
      stats: [
        { k: '总用时 · TOTAL TIME', v: fmtTimer(state.finishTime), sub: '', cls: '' },
        { k: '对比最佳 · VS BEST', v: deltaTxt, sub: deltaSub, cls: isBest ? 'green' : 'red' },
        { k: '最高速度 · TOP SPEED', v: String(Math.round(state.topSpeed * 3.6)), sub: 'KM/H', cls: '' },
      ],
    });
    emit('finish', makeFinishPayload('finish', SEG.endS, state.finishTime));
    }
  }
  prevRailHit = state.railHit;
  prevNitroActive = player.nitroActive;
  prevNitroLock = player.nitroLock;
  storyStep(dt, true);
}

// ------------------------------------------------------------------ per-frame visual update
function updateScene(t, dt) {
  skyUniforms.uTime.value = t;
  gradePass.uniforms.uTime.value = t;
  gradePass.uniforms.uSpeed.value = clamp(Math.abs(player.v) / 68, 0, 1);
  gradePass.uniforms.uNitro.value = clamp(player.nitroPower || 0, 0, 1);
  gradePass.uniforms.uDrift.value = clamp(player.drift || 0, 0, 1);

  const driftDir = Math.sign(player.latV) || Math.sign(player.steer) || 0;   // +1 = sliding right
  const np = player.nitroPower || 0;

  // ---------------- hero car pose: yaw into the slide, counter-steer, body roll/pitch + suspension
  const f = roadFrame(player.z);
  const fx = f.x, fy = f.y, fz = f.z, ftx = f.tx, fty = f.ty, ftz = f.tz, frx = f.rx, frz = f.rz, fyaw = f.yaw;
  const px = fx + frx * player.lat;
  const pz = fz + frz * player.lat;

  // right-hand slide (latV>0): nose points right (negative rotation.y) into the corner, body leans left (outward, +roll)
  const yawOff = driftVisualYaw(player, Math.abs(player.v));
  const rollTarget = clamp(player.latV * 0.008 + player.drift * driftDir * 0.05, -0.12, 0.12);
  const pitchTarget = clamp(player.throttle * 0.018 - player.brake * 0.030, -0.045, 0.028);
  VIS.roll += (rollTarget - VIS.roll) * (1 - Math.exp(-9 * dt));
  VIS.pitch += (pitchTarget - VIS.pitch) * (1 - Math.exp(-10 * dt));

  // suspension spring-damper: road buzz + offroad rattle + collision/rail kick
  const speedN = Math.min(1, Math.abs(player.v) / 50);
  const heaveForce = (Math.sin(player.z * 0.63) * 0.9 + Math.sin(player.z * 1.71 + 1.3) * 0.55) * 1.5 * speedN
    + (player.offroad ? Math.sin(t * 21.0) * 2.2 : 0) + state.shake * 3.2;
  VIS.heaveV += (-VIS.heave * 150 - VIS.heaveV * 14 + heaveForce) * dt;
  VIS.heave += VIS.heaveV * dt;
  if (VIS.heave > 0.12) VIS.heave = 0.12; else if (VIS.heave < -0.12) VIS.heave = -0.12;

  const slopePitch = Math.atan2(fty, Math.hypot(ftx, ftz));
  hero.position.set(px, fy + VIS.heave, pz);
  hero.rotation.set(VIS.pitch + slopePitch, fyaw + yawOff, VIS.roll);
  player.yaw = fyaw + yawOff;

  // wheels: roll at v / wheelRadius, front wheels counter-steer while drifting
  VIS.wheelSpin -= (player.v / 0.42) * dt;
  if (VIS.wheelSpin > 6.2831853 || VIS.wheelSpin < -6.2831853) VIS.wheelSpin %= 6.2831853;
  const driftBlend = clamp(player.drift * 1.5, 0, 1);
  const wheelSteerTarget = clamp(driftDir * player.drift * 0.35 - player.steer * 0.26 * (1 - driftBlend), -0.35, 0.35);
  VIS.wheelSteer += (wheelSteerTarget - VIS.wheelSteer) * (1 - Math.exp(-12 * dt));
  for (let i = 0; i < heroWheels.length; i++) {
    const w = heroWheels[i];
    w.spin.rotation.x = VIS.wheelSpin;
    if (w.front) w.steer.rotation.y = VIS.wheelSteer;
  }

  // tail lamps brighten under braking; white reverse lamps light while backing up; hot cores & ground glow follow brake/nitro
  const tailMat = hero.userData.tailMat;
  if (tailMat) tailMat.emissiveIntensity = 5.2 + player.brake * 13.0 + np * 1.2;
  const tailCore = hero.userData.tailCore;
  if (tailCore && !hero.userData.coolTail) {
    tailCore.color.setRGB(1.25 + player.brake * 1.7 + np * 0.2, 0.46 + player.brake * 0.55, 0.26 + player.brake * 0.30);
  }
  const brakeLights = hero.userData.brakeLights;
  if (brakeLights) {
    const bi = 1.1 + player.brake * 5.6 + np * 1.2;
    for (let i = 0; i < brakeLights.length; i++) brakeLights[i].intensity = bi;
  }
  const heroGlowMat = hero.userData.glowMat;
  if (heroGlowMat) heroGlowMat.opacity = 0.32 + player.brake * 0.36 + np * 0.14;
  const revMat = hero.userData.reverseMat;
  if (revMat) revMat.emissiveIntensity = (player.reversing || player.v < -0.3) ? 4.5 : 0;

  // world matrices for FX emission (hero pose is final from here on)
  hero.updateMatrixWorld(true);

  // ---------------- chase camera: speed-pulled distance, accel/brake + nitro kick, drift-aware gaze, power FOV, deterministic shake
  const cdt = Math.max(0, Math.min(dt, 0.05));
  // when the simulation was stepped ahead of visual updates (renderNow after a stepGame loop), ease the camera
  // scalars over the missed sim time so framing matches what real-time play would show
  const simGap = state.phase === 'racing' ? state.time - cam.lastSimTime : 0;
  const lagDt = simGap > cdt * 1.6 ? Math.min(simGap, 0.45) : cdt;
  cam.lastSimTime = state.time;
  const vAbs = Math.abs(player.v);
  const speedSS = smoothstep(0, 68, vAbs);
  const nitroEdge = !!player.nitroActive && !cam.prevNitro;
  cam.prevNitro = !!player.nitroActive;
  if (nitroEdge) { cam.nitroKick = 0.5; cam.fovKick = 4.0; cam.fovKickHold = 0.06; }
  cam.nitroKick *= Math.exp(-lagDt / 0.06);
  if (cam.nitroKick < 0.002) cam.nitroKick = 0;
  // +4 deg nitro FOV kick: brief 0.06 s hold for a punchy jump, then decays to 0 by 0.2 s so it partially falls back
  if (cam.fovKickHold > 0) cam.fovKickHold = Math.max(0, cam.fovKickHold - lagDt);
  else cam.fovKick = Math.max(0, cam.fovKick - lagDt * (4.0 / 0.14));

  // longitudinal acceleration (smoothed): launch pulls the camera back +0.5 m, hard braking tucks in -0.4 m
  if (lagDt !== cdt) { cam.prevV = player.v; cam.accel = 0; }
  const rawAcc = cdt > 1e-4 ? (player.v - cam.prevV) / cdt : 0;
  cam.prevV = player.v;
  cam.accel += (clamp(rawAcc, -40, 40) - cam.accel) * (1 - Math.exp(-6 * lagDt));
  const accelPull = 0.5 * smoothstep(2.5, 12, cam.accel) - 0.4 * smoothstep(9, 20, -cam.accel);

  const distT = 6.9 + 1.2 * speedSS + accelPull + cam.nitroKick;
  cam.dist += (distT - cam.dist) * (1 - Math.exp(-6.0 * lagDt));
  const hT = 1.35 + 0.25 * speedSS;
  cam.h += (hT - cam.h) * (1 - Math.exp(-6.0 * lagDt));
  cam.lat += (0.55 * player.lat - cam.lat) * (1 - Math.exp(-5.5 * lagDt));   // only 55% of the lateral slide
  const camOff = clamp(cam.lat, -4.3, 4.3);

  // look target: road tangent point 13-16 m ahead of the car blended with the car heading (weight 0.35+0.25*drift);
  // the lateral look offset is eased so the camera lags and exposes the slide angle during drifts
  const lookDist = 13.0 + 3.0 * smoothstep(0, 68, vAbs);
  const driftN = clamp(player.drift || 0, 0, 1);
  // 甩尾时镜头不要跟着车头转：只轻微跟随车身横移，把车头相对路面的偏角留在画面里（否则甩尾角会被镜头抵消）
  const inDrift = smoothstep(0.15, 0.7, driftN);
  const wLat = lerp(0.35, 0.16, inDrift) + 0.20 * smoothstep(3.0, 6.0, Math.abs(player.lat));
  const wYaw = lerp(0.30, 0.04, inDrift);
  const lookLatT = clamp(wLat * player.lat + wYaw * Math.sin(-yawOff) * lookDist, -4.4, 4.4);
  cam.lookLat += (lookLatT - cam.lookLat) * (1 - Math.exp(-5.0 * lagDt));

  // impact pulses (guardrail / car contact) add a 0.12 s shock on top of state.shake
  if (player.hitFx.seq !== cam.lastHitSeq) {
    cam.lastHitSeq = player.hitFx.seq;
    if (player.hitFx.seq !== 0 && (state.time - player.hitFx.time) < 0.25 && state.phase === 'racing') {
      cam.impactT = 0.12;
      cam.impactAmp = 0.55 + 0.65 * (player.hitFx.strength || 0.6);
    }
  }
  if (cam.impactT > 0) cam.impactT = Math.max(0, cam.impactT - cdt);
  const impactK = cam.impactT > 0 ? (cam.impactT / 0.12) * cam.impactAmp : 0;

  // slow body sway only (~1.5-2.7 Hz); the old 47/53 rad/s (~8 Hz) micro-vibration read as constant picture jitter
  const sh = state.shake * state.shake;
  const rumble = np * 0.012 + (player.offroad ? 0.020 : 0) + player.drift * 0.008;
  const vibAmp = sh * 0.20 + rumble * (0.35 + 0.65 * Math.min(1, vAbs / 60));
  const impactAmp = impactK * 0.090;
  const vibX = (Math.sin(t * 9.5) * 0.62 + Math.sin(t * 15.3 + 1.2) * 0.38) * vibAmp + Math.sin(t * 74.0 + 0.3) * impactAmp;
  const vibY = (Math.sin(t * 10.7 + 0.7) * 0.62 + Math.sin(t * 16.9 + 2.1) * 0.38) * vibAmp + Math.sin(t * 89.0 + 1.1) * impactAmp;

  // camera rides the road centreline behind the car (bf = frame back along the course, so it follows hairpins
  // instead of swinging off the road / into the bank and rails)
  const bf = roadFrame(player.z + cam.dist);
  const bfrx = bf.rx, bfrz = bf.rz;
  const camX = bf.x + bfrx * camOff;
  const camZ = bf.z + bfrz * camOff;
  const camY = bf.y + cam.h;
  camera.position.set(camX + bfrx * vibX, camY + vibY, camZ + bfrz * vibX);

  const lf = roadFrame(player.z - lookDist);
  const lwx = lf.x + lf.rx * cam.lookLat, lwy = lf.y + 0.62, lwz = lf.z + lf.rz * cam.lookLat;
  camera.lookAt(lwx + frx * vibX * 0.35, lwy + vibY * 0.35, lwz + frz * vibX * 0.35);
  // cached camera forward (used for AI behind-camera culling)
  {
    let dx = lwx - camera.position.x, dy = lwy - camera.position.y, dz = lwz - camera.position.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    cam.fwdX = dx / dl; cam.fwdY = dy / dl; cam.fwdZ = dz / dl;
  }

  // FOV: 46 + 12*smoothstep(0,70,v) + 6*nitroPower + 2*drift + nitro kick (+4, 0.2s) + throttle/accel surge
  const surge = 2.0 * clamp(player.throttle, 0, 1) * smoothstep(8, 40, Math.max(0, player.v));
  const fovT = 46 + 12 * smoothstep(0, 70, vAbs) + 6 * np + 2 * driftN + cam.fovKick + surge;
  cam.fov += (fovT - cam.fov) * (1 - Math.exp(-16.0 * lagDt));
  camera.fov = clamp(cam.fov, 44, 84);
  camera.updateProjectionMatrix();

  // ---------------- AI pose: yaw from lateral velocity, roll from lateral acceleration
  // anti-pop: only hidden when an AI sits behind the camera plane or within 2.0 m of the lens
  for (let i = 0; i < aiCars.length; i++) {
    const ai = aiCars[i];
    const fa = roadFrame(ai.z);
    const fax = fa.x, fay = fa.y, faz = fa.z, farx = fa.rx, farz = fa.rz, fayaw = fa.yaw;
    const agx = fax + farx * ai.lat, agy = fay + Math.sin(t * 1.8 + ai.bias * 6.0) * 0.003, agz = faz + farz * ai.lat;
    ai.group.position.set(agx, agy, agz);
    const rollT = clamp((ai.accelLat || 0) * 0.0022 + (ai.latV || 0) * 0.006, -0.10, 0.10);
    ai.roll += (rollT - ai.roll) * (1 - Math.exp(-8 * dt));
    const yawA = clamp(-(ai.latV || 0) / 18, -0.20, 0.20) + (ai.slip || 0);
    const slopeA = Math.atan2(fa.ty, Math.hypot(fa.tx, fa.tz));
    ai.group.rotation.set(slopeA, fayaw + yawA, ai.roll);
    // wheels: roll with road speed, front wheels hint at the lane change
    const aw = ai.group.userData.aiWheels;
    if (aw && aw.length) {
      ai.wheelSpin = ((ai.wheelSpin || 0) - (ai.v * dt) / 0.42) % 6.2831853;
      const stT = clamp(-(ai.latV || 0) / 22, -0.28, 0.28);
      ai.wheelSteer = (ai.wheelSteer || 0) + (stT - (ai.wheelSteer || 0)) * (1 - Math.exp(-10 * dt));
      for (let w = 0; w < aw.length; w++) {
        aw[w].spin.rotation.x = ai.wheelSpin;
        if (aw[w].front) aw[w].steer.rotation.y = ai.wheelSteer;
      }
    }
    const adx = agx - camera.position.x, ady = agy - camera.position.y, adz = agz - camera.position.z;
    const along = adx * cam.fwdX + ady * cam.fwdY + adz * cam.fwdZ;
    const d2 = adx * adx + ady * ady + adz * adz;
    ai.group.visible = !(along < 0.25 || d2 < 7.2);   // hidden if behind camera plane or within ~2.7 m of the lens (no camera clipping)
  }

  // ---------------- exhaust flames: throttle + continuous nitroPower blend (nitro = longer blue-white jet)
  const flame = 0.35 + player.throttle * 0.50 + np * 0.55;
  const outerR = 1.0 - 0.45 * np, outerG = 0.56 + 0.16 * np, outerB = 0.22 + 0.78 * np;
  const coreR = 1.0 - 0.18 * np, coreG = 0.95 - 0.02 * np, coreB = 0.85 + 0.15 * np;
  for (let i = 0; i < heroJets.length; i++) {
    const j = heroJets[i];
    const ph = t * 34.0 + i * 2.1;
    const flick = (0.80 + 0.20 * Math.sin(ph) + 0.10 * Math.sin(ph * 2.3 + 0.7)) * flame;
    const len = (1.05 + 0.30 * Math.sin(ph * 1.4 + 0.5)) * (0.55 + flame * 0.75 + np * 0.62);
    const wid = (0.92 + 0.18 * Math.sin(ph * 1.9)) * (0.85 + np * 0.42);
    j.outer.scale.set(wid, len, 1);
    j.core.scale.set(wid * (0.9 + 0.12 * Math.sin(ph * 2.6 + 1.1)), len * (0.86 + 0.28 * Math.sin(ph * 3.1)), 1);
    j.outer.material.opacity = Math.min(1, 0.85 * flick + np * 0.22);
    j.core.material.opacity = Math.min(1, 1.0 * flick + np * 0.20);
    j.outer.material.color.setRGB(outerR, outerG, outerB);
    j.core.material.color.setRGB(coreR, coreG, coreB);
  }

  // ---------------- procedural race props (flags, start lights, lens flare) + pooled particle FX
  props.update(t, state, camera, dt);
  fxCtx.fx = fx; fxCtx.fy = fy; fxCtx.fz = fz;
  fxCtx.ftx = ftx; fxCtx.fty = fty; fxCtx.ftz = ftz; fxCtx.frx = frx; fxCtx.frz = frz;
  fxSys.update(t, dt, fxCtx);
}

// ------------------------------------------------------------------ HUD update
// Start lights: pure presentation driven by state.time (never blocks input / phase); same timetable as the world gantry lens.
// 0-0.4s box hidden, 0.4s lamp 1 red, 0.8s lamp 2 red, 1.2s all three green, fade 1.5s -> 1.8s.
function updateStartLights() {
  let op = 0, s1 = 0, s2 = 0, s3 = 0, green = false;
  if (state.phase === 'racing') {
    const st = state.time;
    if (st >= 0.4 && st < 1.8) {
      if (st >= 1.2) { s1 = 1; s2 = 1; s3 = 1; green = true; }
      else { s1 = 1; if (st >= 0.8) s2 = 1; }
      op = st < 1.5 ? 1 : Math.max(0, 1 - (st - 1.5) / 0.3);
    }
  }
  const opS = op <= 0 ? '0' : op.toFixed(2);
  const sig = opS + '|' + (green ? 'g' : 'r') + '|' + s1 + s2 + s3;
  if (HUDC.lights === sig) return;
  HUDC.lights = sig;
  if (!startLights) return;
  startLights.style.opacity = opS;
  if (sl1) sl1.className = s1 ? (green ? SL_CLASS[2] : SL_CLASS[1]) : SL_CLASS[0];
  if (sl2) sl2.className = s2 ? (green ? SL_CLASS[2] : SL_CLASS[1]) : SL_CLASS[0];
  if (sl3) sl3.className = s3 ? (green ? SL_CLASS[2] : SL_CLASS[1]) : SL_CLASS[0];
}

function updateTrackFlavor() {
  if (!flavorBar || !TRACK_FLAVOR) return;
  if (_QS.get('story') === '1' || SEG.active) { if (flavorShown) { flavorBar.classList.remove('show', 'high', 'mustplay'); flavorShown = false; } return; }
  const on = state.phase === 'racing' && state.time >= 1.8 && state.time <= 6.4;
  if (on) {
    if (!flavorShown) {
      if (flavorSpeaker) flavorSpeaker.textContent = TRACK_FLAVOR.introWho;
      if (flavorText) flavorText.textContent = TRACK_FLAVOR.intro;
      if (flavorAvatar) { flavorAvatar.src = TRACK_FLAVOR.introPortrait; flavorAvatar.alt = TRACK_FLAVOR.introWho; }
      flavorBar.classList.remove('high', 'mustplay');
    }
    flavorBar.classList.add('show');
  } else {
    flavorBar.classList.remove('show');
  }
  flavorShown = on;
}

function updateHUD(t, dt) {
  updateStartLights();
  updateTrackFlavor();
  const phase = state.phase;
  // story segments measure progress across [SEG.startS, SEG.endS]; free mode keeps 0..ROAD_RANGE
  const range = SEG.active ? Math.max(1, SEG.endS - SEG.startS) : ROAD_RANGE;

  // GO! flash for the launch window (state.time 0..1.8 s, deterministic; fades 1.5 -> 1.8 s with the lights),
  // then hand #offroad over to the off-road warning for the rest of the race.
  if (phase === 'racing' && state.time < 1.8) {
    const goOp = state.time < 1.5 ? 1 : Math.max(0, (1.8 - state.time) / 0.3);
    setHudWarn('GO!', '#7dffa0', goOp > 0 ? goOp.toFixed(2) : '0');
  } else if (phase === 'racing') {
    setHudWarn('OFF ROAD — SLOWING DOWN', '#ffd21e', player.offroad ? '1' : '0');
  } else {
    setHudWarn('OFF ROAD — SLOWING DOWN', '#ffd21e', '0');
  }

  if (phase === 'ready') {
    hudText(hudTimer, 'timer', '00:00:00');
    hudText(hudSpeed, 'speed', '0');
    hudText(hudProgText, 'progText', '0 / ' + range + ' M');
    hudStyle(hudProgFill, 'progFill', 'width', '0%');
    hudStyle(hudProgDot, 'progDot', 'left', '0%');
    hudStyle(hudN2o, 'n2oW', 'width', (clamp(player.nitro, 0, 1) * 100).toFixed(1) + '%');
    hudClass(hudN2oRow, 'n2oOn', 'active', false);
    hudText(hudPos, 'pos', String(PLAYER_START_POS));
    hudText(hudPostot, 'postot', '/ ' + AI_TOTAL);
    hudClass(hudPos, 'posFirst', 'first', false);
    hudText(hudGear, 'gear', '1');
    hudClass(hudGear, 'gearRev', 'rev', false);
    hudStyle(hudRpmFill, 'rpmW', 'width', '0%');
    hudClass(hudRpmFill, 'rpmHot', 'hot', false);
    hudClass(hudRpmBar, 'rpmHotBar', 'hot', false);
    hudStyle(hudHb, 'hbOp', 'opacity', '0');
    hudStyle(hudDrifting, 'driftOp', 'opacity', '0');
    hudStyle(hudDriftFill, 'driftW', 'width', '0%');
    prevPos = state.pos;
    prevShiftTimer = 0;
    return;
  }

  const finished = phase === 'finished';
  hudText(hudTimer, 'timer', fmtTimer(finished ? state.finishTime : state.time));
  hudText(hudSpeed, 'speed', String(Math.round(Math.abs(player.v) * 3.6)));

  // gear: 'R' while reversing (v < -0.5), otherwise 1..6 (tolerates missing gear field)
  const gearN = Number.isFinite(player.gear) ? clamp(Math.round(player.gear), 1, 6) : 1;
  const reversing = player.v < -0.5;
  hudText(hudGear, 'gear', reversing ? 'R' : String(gearN));
  hudClass(hudGear, 'gearRev', 'rev', reversing);

  // rpm bar: width follows player.rpm, red-hot gradient + glow above 0.85, 120ms white flash on upshift
  const rpm = clamp(Number.isFinite(player.rpm) ? player.rpm : 0, 0, 1);
  hudStyle(hudRpmFill, 'rpmW', 'width', (rpm * 100).toFixed(1) + '%');
  const hot = rpm > 0.85;
  hudClass(hudRpmFill, 'rpmHot', 'hot', hot);
  hudClass(hudRpmBar, 'rpmHotBar', 'hot', hot);
  if (!finished) {
    const shT = Number.isFinite(player.shiftTimer) ? player.shiftTimer : 0;
    if (shT > prevShiftTimer + 0.002) triggerShiftFlash();
    prevShiftTimer = shT;
  }

  // handbrake + drift indicators
  hudStyle(hudHb, 'hbOp', 'opacity', player.handbrake ? '1' : '0');
  const drift = clamp(Number.isFinite(player.drift) ? player.drift : 0, 0, 1);
  const driftOn = drift > 0.12;
  hudStyle(hudDrifting, 'driftOp', 'opacity', driftOn ? Math.min(1, 0.25 + (drift - 0.12) * 4).toFixed(2) : '0');
  hudStyle(hudDriftFill, 'driftW', 'width', (drift * 100).toFixed(1) + '%');

  // nitro bar + active glow
  hudStyle(hudN2o, 'n2oW', 'width', (clamp(player.nitro, 0, 1) * 100).toFixed(1) + '%');
  hudClass(hudN2oRow, 'n2oOn', 'active', !!player.nitroActive);

  // course progress (story segments: clamp to the chapter range, frozen at the end once a short chapter has ended)
  const prog = SEG.active
    ? clamp((story.chapterEnded ? SEG.endS : roadLen(player.z)) - SEG.startS, 0, range)
    : (finished ? ROAD_RANGE : clamp(roadLen(player.z), 0, ROAD_RANGE));
  hudText(hudProgText, 'progText', Math.round(prog) + ' / ' + range + ' M');
  const frac = prog / range;
  const pct = Math.max(1.5, frac * 100).toFixed(2) + '%';
  hudStyle(hudProgFill, 'progFill', 'width', pct);
  hudStyle(hudProgDot, 'progDot', 'left', pct);

  // position, overtake / position-lost feedback, leader glow
  const posN = state.pos;
  if (!finished && prevPos > 0 && posN !== prevPos) {
    if (posN < prevPos) {
      showPosPop('+' + (prevPos - posN), true);
      showToast('OVERTAKE!', 'good');
    } else {
      showPosPop('-' + (posN - prevPos), false);
      showToast('POSITION LOST', 'bad');
    }
  }
  prevPos = posN;
  hudText(hudPos, 'pos', String(posN));
  hudText(hudPostot, 'postot', '/ ' + AI_TOTAL);
  hudClass(hudPos, 'posFirst', 'first', posN === 1);
}

// ------------------------------------------------------------------ layout scaling (fit 1920x1080 stage to window)
function fitStage() {
  // play.html defines window.__fitStage inline and runs it before this module loads, so the stage is
  // already scaled on slow networks (no unscaled HUD/overlay flash); keep using that single implementation.
  if (typeof window.__fitStage === 'function') { window.__fitStage(); return; }
  const s = Math.min(innerWidth / W, innerHeight / H);
  stage.style.transform = `scale(${s})`;
  stage.style.left = ((innerWidth - W * s) / 2) + 'px';
  stage.style.top = ((innerHeight - H * s) / 2) + 'px';
}
addEventListener('resize', fitStage);
fitStage();

camera.position.set(0, 2.0, 11.5);
camera.lookAt(0, 0.6, -8);

// ------------------------------------------------------------------ main loop
// frame-time telemetry (EMA, diagnostic only; never read by gameplay) exposed through window.__game.perf / renderStats()
const perf = { frameMs: 0, workMs: 0, frames: 0, lastWorkMs: 0 };
let lastT = performance.now();
let bootFrames = 0;   // frames rendered while the boot veil is still up (reveal after 2 clean frames)
function tick(now) {
  // rAF timestamps can precede lastT on the very first frame (long module init) -> never allow negative dt
  const rawMs = now - lastT;
  const dt = Math.max(0, Math.min(0.05, rawMs / 1000));
  lastT = now;
  const t = now / 1000;
  if (perf.frames > 0) perf.frameMs += (rawMs - perf.frameMs) * 0.05;
  perf.frames++;
  if (uiPaused) {
    // UI pause: skip stepGame + freeze the frame, duck audio to silence; any driving key / Enter / R resumes
    updateAudio(dt, true);
    requestAnimationFrame(tick);
    return;
  }
  const w0 = performance.now();
  // story mode: stepGame already invokes onTick once per step; when the step does not run (paused / chapterEnded /
  // ready / finished) the hook is driven from here so the story clock keeps advancing (never both in one frame)
  if (state.phase === 'racing' && !story.paused && !story.chapterEnded) stepGame(dt);
  else if (story.hook) storyStep(dt, false);
  updateScene(t, dt);
  updateHUD(t, dt);
  updateAudio(dt, false);
  drawMinimap();
  renderer.info.reset();
  composer.render();
  perf.lastWorkMs = performance.now() - w0;
  perf.workMs += (perf.lastWorkMs - perf.workMs) * 0.05;
  if (document.documentElement.classList.contains('booting')) {
    // free mode: reveal once the canvas has drawn; story mode: wait until story_engine has shown its first layer
    if (!STORY_MODE || (window.__story && window.__story.ready === true)) {
      bootFrames++;
      if (bootFrames >= 2) document.documentElement.classList.remove('booting');
    }
  }
  requestAnimationFrame(tick);
}

// progress bar: tick marks at the checkpoint gates, range label derived from the course length
// (setSegment(null) restores the free-mode 0..ROAD_RANGE scale; story chapters call setSegment via resetRace)
setSegment(null);

// explicit story entry: play.html?story=1 (free mode keeps the original overlay + Enter/R flow untouched)
const STORY_MODE = new URLSearchParams(location.search).get('story') === '1';
if (STORY_MODE) {
  document.documentElement.classList.add('story-mode');
  overlay.style.display = 'none';
} else {
  document.title = TRACK.pageTitle;
  showOverlay(TRACK.en, TRACK.name + ' · 下山计时赛 · ' + (ROAD_RANGE / 1000).toFixed(1) + ' KM · 8 车同场', {
    kicker: TRACK.kicker,
    cta: '按 ENTER 开始比赛',
  });
}
requestAnimationFrame(tick);

// test hooks for headless verification
window.__game = {
  state, player, aiCars, keys, resetRace, stepGame,
  camera,
  camState: cam,
  audio: audioSys,
  renderer,
  composer,
  perf,
  get uiPaused() { return uiPaused; },
  fxStats() { return fxSys.stats(); },
  cornerSpeedAt,
  roadCurv,
  roadFrame,
  terrainAt,
  terrainOffsetAt,
  // story-mode hooks (see contract: inert in free mode unless the story engine attaches)
  setSegment,
  getSegment,
  attachStory,
  setStoryPaused,
  setStoryChapterEnded,
  getStoryRuntime,
  on,
  off,
  roadLen,
  constants: Object.freeze({
    COURSE_LEN,
    ROAD_RANGE,
    SPLITS: Object.freeze(SPLITS.slice()),
    PLAYER_START_Z,
    PLAYER_START_LAT,
    PLAYER_START_POS,
    AI_GRID_Z: Object.freeze(AI_GRID_Z.slice()),
    AI_LANES: Object.freeze(AI_LANES.slice()),
    AI_NAMES: Object.freeze(AI_NAMES.slice()),
    FINISH_Z,
  }),
  // renderer.info totals for the last rendered frame (all composer passes) + frame/work EMA timings
  renderStats() {
    const r = renderer.info.render, m = renderer.info.memory;
    return {
      calls: r.calls, triangles: r.triangles, points: r.points, lines: r.lines,
      geometries: m.geometries, textures: m.textures, programs: renderer.info.programs ? renderer.info.programs.length : 0,
      renderScale: RENDER_SCALE, frameMs: +perf.frameMs.toFixed(2), workMs: +perf.workMs.toFixed(2), frames: perf.frames,
    };
  },
  simulate(seconds, dt = 1 / 60, keyMap = {}) {
    Object.assign(keys, keyMap);
    for (let s = 0; s < seconds; s += dt) {
      if (state.phase === 'racing' && !story.paused && !story.chapterEnded) stepGame(dt);
      else if (story.hook) storyStep(dt, false);
    }
    for (const k in keyMap) keys[k] = false;
  },
  renderNow(t = performance.now() / 1000) {
    updateScene(t, 1 / 60); updateHUD(t, 1 / 60); drawMinimap();
    renderer.info.reset();
    composer.render();
  },
};
window.__ready = true;
if (STORY_MODE) {
  import('./story_engine.js')
    .then((m) => m.bootStory(window.__game))
    .catch((err) => console.error('[story] boot failed', err));
}
