// Procedural Forza-style coastal chase scene. All assets generated in code.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildDetailedCar } from './car_detail.js';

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
renderer.toneMappingExposure = 0.70;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.insertBefore(renderer.domElement, stage.firstChild);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xd9c0a0, 0.0005);

const camera = new THREE.PerspectiveCamera(44, W / H, 0.1, 20000);
camera.position.set(0, 2.30, 9.4);

// ------------------------------------------------------------------ sky
const SUN_DIR = new THREE.Vector3(-0.40, 0.145, -0.90).normalize();

const skyUniforms = {
  uSunDir: { value: SUN_DIR },
  uTime: { value: 0 },
  uEnv: { value: 0 },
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

    float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      float a = hash(i), b = hash(i+vec2(1.0,0.0)), c = hash(i+vec2(0.0,1.0)), d = hash(i+vec2(1.0,1.0));
      return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
    }
    float fbm(vec2 p){
      float v = 0.0, a = 0.5;
      for (int i=0;i<5;i++){ v += a*noise(p); p = p*2.03 + vec2(17.3, 9.1); a *= 0.5; }
      return v;
    }

    void main(){
      vec3 dir = normalize(vWorld - cameraPosition);
      float h = dir.y;
      vec3 sunDir = normalize(uSunDir);

      // ---- base sky gradient: golden sunset low, deep blue-grey high
      vec3 skyLow  = vec3(1.00, 0.56, 0.17);
      vec3 skyMid  = vec3(0.34, 0.40, 0.52);
      vec3 skyHigh = vec3(0.035, 0.080, 0.170);
      vec3 sky = mix(skyLow, skyMid, smoothstep(0.0, 0.070, h));
      sky = mix(sky, skyHigh, smoothstep(0.05, 0.30, h));

      float s = max(dot(dir, sunDir), 0.0);
      sky += vec3(1.00, 0.40, 0.08) * pow(s, 6.0) * 0.42;
      sky += vec3(1.00, 0.66, 0.26) * pow(s, 28.0) * 0.95;
      sky += vec3(2.00, 1.15, 0.55) * pow(s, 260.0) * 3.4;
      sky += vec3(2.20, 1.45, 0.85) * pow(s, 3000.0) * 6.0;

      // ---- cumulus field (projected cloud plane, softened near horizon)
      vec2 p = dir.xz / (max(h, 0.0) + 0.26) * 1.30;
      float farFade = smoothstep(0.004, 0.040, h);
      p += vec2(uTime * 0.006, uTime * 0.0026);
      p = clamp(p, vec2(-200.0), vec2(200.0));

      vec2 w = vec2(fbm(p * 0.38 + vec2(3.7, 1.9)), fbm(p * 0.38 + vec2(9.1, 4.4)));
      vec2 q = p + (w - 0.5) * 3.1;
      float d = fbm(q * 0.55);
      d += (fbm(q * 2.7 + vec2(uTime * 0.004, 0.0)) - 0.5) * 0.26 * smoothstep(0.28, 0.55, d);

      float cov = smoothstep(0.435, 0.515, d);
      float d2 = fbm(p * 1.45 + vec2(17.0, 3.0));
      cov = clamp(max(cov, smoothstep(0.500, 0.570, d2) * 0.92), 0.0, 1.0);
      cov *= farFade;
      cov *= mix(0.65, 1.0, smoothstep(0.012, 0.10, h));

      // pseudo-volumetric shading: high-frequency detail + dense cores dark, edges catch sun
      vec2 sund = normalize(sunDir.xz);
      float dS = fbm(q * 0.55 + sund * 0.60);
      float dS2 = fbm((q + sund * 0.25) * 0.55);
      float fine = fbm(q * 5.5 + vec2(uTime * 0.012, 0.0));
      float edge = clamp(1.0 - (d - 0.42) * 4.5, 0.0, 1.0);
      float lit = clamp(0.05 + edge * 0.36 + (d - dS) * 14.0 + (d - dS2) * 4.0 + (fine - 0.5) * 0.9, 0.0, 1.0);
      lit *= mix(0.62, 1.0, smoothstep(0.0, 0.30, h));
      vec3 cSh  = vec3(0.048, 0.064, 0.130);
      vec3 cLit = vec3(1.55, 1.00, 0.60);
      vec3 cloud = mix(cSh, cLit, lit);
      // hot orange-rimmed edges near the sun
      float rim = pow(clamp(1.0 - (d - 0.42) * 3.0, 0.0, 1.0), 2.0) * pow(s, 3.5);
      cloud += vec3(1.00, 0.50, 0.16) * (rim * 1.4 + pow(s, 2.5) * (1.0 - 0.8 * lit));
      cloud += vec3(1.00, 0.72, 0.40) * pow(s, 20.0) * pow(clamp(1.0 - cov, 0.0, 1.0), 1.0) * 0.55;
      cloud *= mix(0.62, 1.02, smoothstep(0.0, 0.40, h));

      // ---- cirrus
      float dc = fbm(p * 0.30 + vec2(4.0, uTime * 0.006));
      vec3 col = mix(sky, cloud, cov);
      col = mix(col, vec3(1.06, 0.88, 0.78), smoothstep(0.60, 0.84, dc) * 0.10 * (1.0 - cov));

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
      col = mix(vec3(0.99, 0.76, 0.50), col, smoothstep(-0.010, 0.038, h));

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMat);
sky.frustumCulled = false;
sky.renderOrder = -10;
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

// ------------------------------------------------------------------ lights
const sun = new THREE.DirectionalLight(0xffd2a2, 3.4);
sun.position.copy(SUN_DIR).multiplyScalar(500);
scene.add(sun);
const hemi = new THREE.HemisphereLight(0x9ab8dd, 0x6a5a3c, 0.55);
scene.add(hemi);

// ------------------------------------------------------------------ road path
const SPEED = 62.0; // m/s (~223 km/h)
function roadU(z) { return clamp((60 - z) / 900, 0, 1); }
function roadS(z) { const u = roadU(z); return u * u * (3 - 2 * u); }
function roadX(z) { const s = roadS(z); return 64 * s * s; }
function roadY(z) { const s = roadS(z); return 9.0 * s * s; }
const _fr = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, rx: 0, rz: 0, yaw: 0 };
function roadFrame(z) {
  const e = 0.75;
  const x = roadX(z), y = roadY(z);
  let tx = roadX(z - e) - x, ty = roadY(z - e) - y, tz = -e;
  const tl = Math.hypot(tx, ty, tz); tx /= tl; ty /= tl; tz /= tl;
  let rx = -tz, rz = tx;
  const rl = Math.hypot(rx, rz); rx /= rl; rz /= rl;
  _fr.x = x; _fr.y = y; _fr.z = z; _fr.tx = tx; _fr.ty = ty; _fr.tz = tz; _fr.rx = rx; _fr.rz = rz;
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
const grilleTex = makeGrilleTexture();
const jetTex = makeJetTexture();
const frondTex = new THREE.CanvasTexture(makeFrondTexture().image);
frondTex.colorSpace = THREE.SRGBColorSpace;
const shadowTex = makeShadowTexture();
const glowTex = makeGlowTexture();

// ------------------------------------------------------------------ road + markings
const roadMat = new THREE.MeshStandardMaterial({
  map: asphaltTex, color: 0x565b63, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.18,
});
const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x9a9c98, roughness: 0.98, metalness: 0.0 });
const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f1e6, roughness: 0.42, metalness: 0.0, emissive: 0x1a1a17, emissiveIntensity: 0.25 });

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
    uv.push(0, v, 1, v);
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

const Z_NEAR = 100, Z_FAR = -1080;
// road surface
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, -5.6, 5.6, 0.0, 0.0, roadMat, 7));
// shoulders
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, -6.9, -5.6, 0.01, 0.01, shoulderMat, 10));
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, 5.6, 6.9, 0.01, 0.01, shoulderMat, 10));
// yellow edge lines (sunset highway)
const yellowMat = new THREE.MeshStandardMaterial({ color: 0xd8a520, roughness: 0.45, metalness: 0.0, emissive: 0x2a1c00, emissiveIntensity: 0.3 });
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, -5.18, -5.03, 0.015, 0.015, yellowMat, 10));
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, 5.03, 5.18, 0.015, 0.015, yellowMat, 10));
// dashed lane lines
scene.add(buildDashes(-1.72, 0.16, 4.0, 7.0, Z_NEAR, Z_FAR, 0.016));
scene.add(buildDashes(1.72, 0.16, 4.0, 7.0, Z_NEAR, Z_FAR, 0.016));

// yellow chevrons repeating along the road
const chevronTex = makeChevronTexture();
const chevronMat = new THREE.MeshBasicMaterial({ map: chevronTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
for (let zz = 2.5; zz > -1060; zz -= 21) {
  const f = roadFrame(zz);
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(13.0, 9.0), chevronMat);
  const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw);
  pl.quaternion.copy(q2).multiply(q1);
  pl.position.set(f.x, f.y + 0.035, f.z);
  scene.add(pl);
}

// grass verge between right shoulder and the hill (closes the gap to the sea plane)
const vergeMat = new THREE.MeshStandardMaterial({ color: 0x5c5e37, roughness: 0.98, metalness: 0 });
scene.add(buildRibbon(Z_NEAR, Z_FAR, 2.0, 6.9, 10.4, 0.02, 0.35, vergeMat, 12));

// ------------------------------------------------------------------ guardrails
const postMat = new THREE.MeshStandardMaterial({ color: 0x232b35, roughness: 0.6, metalness: 0.5, envMapIntensity: 0.4 });
const railMat = new THREE.MeshStandardMaterial({ color: 0x707880, roughness: 0.45, metalness: 0.35, envMapIntensity: 0.3 });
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

for (const side of [-1, 1]) {
  const off = side * 7.0;
  scene.add(buildRailBox(Z_NEAR, Z_FAR, 2.0, off, 0.55, 0.64, 0.07, railMat));
  scene.add(buildRailBox(Z_NEAR, Z_FAR, 2.0, off, 0.96, 1.05, 0.07, railMat));
  scene.add(buildRailBox(Z_NEAR, Z_FAR, 2.0, off - side * 0.025, 0.66, 0.90, 0.035, orangeMat));
}

// posts
{
  const step = 2.4;
  const count = Math.floor((Z_NEAR - Z_FAR) / step) + 1;
  const geo = new THREE.BoxGeometry(0.13, 1.06, 0.16);
  const posts = new THREE.InstancedMesh(geo, postMat, count * 2);
  const reflectors = new THREE.InstancedMesh(new THREE.BoxGeometry(0.10, 0.13, 0.035), reflectorMat, Math.ceil(count / 3) * 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
  let pi = 0, ri = 0;
  for (let i = 0; i < count; i++) {
    const z = Z_NEAR - i * step;
    const f = roadFrame(z);
    for (const side of [-1, 1]) {
      e.set(0, f.yaw, 0); q.setFromEuler(e);
      m4.compose(new THREE.Vector3(f.x + f.rx * side * 7.0, f.y + 0.53, f.z + f.rz * side * 7.0), q, sc);
      posts.setMatrixAt(pi++, m4);
      if (i % 3 === 0) {
        m4.compose(new THREE.Vector3(f.x + f.rx * (side * 7.0 - side * 0.05), f.y + 0.80, f.z + f.rz * (side * 7.0 - side * 0.05)), q, sc);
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
  const poleGeo = new THREE.CylinderGeometry(0.07, 0.10, 7.4, 8);
  const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 6);
  const headGeo = new THREE.BoxGeometry(0.55, 0.13, 0.22);
  for (let z = 60; z > -1060; z -= 42) {
    const f = roadFrame(z);
    const px = f.x + f.rx * -7.6, pz = f.z + f.rz * -7.6;
    const g1 = poleGeo.clone(); g1.translate(px, f.y + 3.7, pz);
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
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.25, 6), new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.6, roughness: 0.4 }));
  post.position.set(sx, f.y + 0.62, sz);
  scene.add(post);
}

// striped roadside barriers: red/white left, yellow/black right
{
  const redWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.05 });
  const yellowBlackMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#e8b52a', '#151515'), roughness: 0.55, metalness: 0.15 });

  const step = 1.8, count = Math.floor((Z_NEAR - Z_FAR) / step);
  const geo = new THREE.BoxGeometry(0.03, 0.22, 1.5);
  const inst = new THREE.InstancedMesh(geo, redWhiteMat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1);
  const cRed = new THREE.Color(0xb01a16), cWhite = new THREE.Color(0xece9dc);
  for (let i = 0; i < count; i++) {
    const z = Z_NEAR - i * step;
    const f = roadFrame(z);
    e.set(0, f.yaw, 0); q.setFromEuler(e);
    m4.compose(new THREE.Vector3(f.x + f.rx * -6.95, f.y + 0.62, f.z + f.rz * -6.95), q, sc);
    inst.setMatrixAt(i, m4);
    inst.setColorAt(i, i % 2 ? cRed : cWhite);
  }
  inst.frustumCulled = false;
  scene.add(inst);

  for (let z = 24; z > -1060; z -= 26) {
    const f = roadFrame(z);
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 0.16), yellowBlackMat);
      b.position.set(f.x + f.rx * 7.65 * side, f.y + 0.62, f.z + f.rz * 7.65 * side);
      scene.add(b);
    }
  }

  for (const [zz, h, off] of [[-4, 3.6, 8.5], [-34, 2.8, 8.2]]) {
    const f = roadFrame(zz);
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.3), yellowBlackMat);
    p.position.set(f.x + f.rx * off, f.y + h / 2, f.z + f.rz * off);
    scene.add(p);
  }

  // orange banner on a post near the camera (left)
  const z = -7, f = roadFrame(z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 8), new THREE.MeshStandardMaterial({ color: 0x5b5f63, metalness: 0.7, roughness: 0.4 }));
  pole.position.set(f.x + f.rx * -7.9, f.y + 2.1, f.z + f.rz * -7.9);
  scene.add(pole);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.8), new THREE.MeshStandardMaterial({ map: makeStripeTexture('#d2521c', '#6e1f0c'), roughness: 0.7, side: THREE.DoubleSide }));
  banner.position.set(f.x + f.rx * -7.9, f.y + 3.0, f.z + f.rz * -7.9);
  banner.rotation.y = f.yaw;
  scene.add(banner);
}

// ------------------------------------------------------------------ terrain: hill
const hillMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });

function hillHeight(u, z) {
  const t = Math.max(0, u - 9.5);
  const base = 0.34 * Math.pow(t, 0.95);
  const ridge = (fbm2(z * 0.005 + 3.1, u * 0.010, 4) - 0.5) * Math.min(1, t / 16) * 26;
  const lumps = (fbm2(z * 0.045 + 11.0, u * 0.055, 3) - 0.5) * Math.min(1, t / 6) * 4.0;
  return Math.max(0, base + ridge + lumps);
}

{
  const NU = 110, NZ = 260;
  const pos = [], col = [], idx = [];
  const c1 = new THREE.Color(0x6e7a42), c2 = new THREE.Color(0x8d7c46), c3 = new THREE.Color(0x3a4a26), c4 = new THREE.Color(0x7a6746);
  const tmp = new THREE.Color();
  for (let j = 0; j < NZ; j++) {
    const z = lerp(95, -1090, j / (NZ - 1));
    const f = roadFrame(z);
    for (let i = 0; i < NU; i++) {
      const u = 9.5 + Math.pow(i / (NU - 1), 1.55) * 380;
      const h = hillHeight(u, z);
      pos.push(f.x + f.rx * u, f.y + h, f.z + f.rz * u);
      const n1 = fbm2(z * 0.03 + u * 0.01, u * 0.05, 4);
      const n2 = fbm2(z * 0.11 + 4.0, u * 0.20, 3);
      tmp.copy(c1).lerp(c2, smoothstep(0.42, 0.72, n1) * 0.7);
      tmp.lerp(c3, smoothstep(0.48, 0.78, n2) * 0.7);
      tmp.lerp(c4, smoothstep(0.64, 0.90, fbm2(z * 0.07, u * 0.08, 3)) * 0.4);
      const shade = 0.74 + 0.20 * smoothstep(0, 55, h) + 0.10 * (fbm2(z * 0.02 + 9.0, u * 0.012, 2) - 0.5);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, hillMat);
  m.frustumCulled = false;
  scene.add(m);
}

// cliff dropping to the sea on the left
{
  const NU = 14, NZ = 170;
  const pos = [], col = [], idx = [];
  const rock = new THREE.Color(0x5d5548), grass = new THREE.Color(0x6c7045), dark = new THREE.Color(0x3a3930);
  const tmp = new THREE.Color();
  for (let j = 0; j < NZ; j++) {
    const z = lerp(95, -1090, j / (NZ - 1));
    const f = roadFrame(z);
    for (let i = 0; i < NU; i++) {
      const t = i / (NU - 1);
      const u = -7.0 - Math.pow(t, 1.35) * 75;
      const drop = smoothstep(0.0, 1.0, Math.pow(clamp((i / (NU - 1)) * 1.05, 0, 1), 0.85));
      let y = f.y - 30.0 * drop + (fbm2(z * 0.05, u * 0.10, 3) - 0.5) * 3.0 * (1 - t * 0.4);
      if (y < -29.5) y = -29.5;
      pos.push(f.x + f.rx * u, y, f.z + f.rz * u);
      const n = fbm2(z * 0.08, u * 0.12, 3);
      tmp.copy(rock).lerp(dark, n * 0.6);
      if (i < 3) tmp.lerp(grass, 0.55 - i * 0.16);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let j = 0; j < NZ - 1; j++) {
    for (let i = 0; i < NU - 1; i++) {
      const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1.0, metalness: 0, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  scene.add(m);
}

// ------------------------------------------------------------------ sea
const seaUniforms = {
  uTime: { value: 0 },
  uSunDir: { value: SUN_DIR },
  uCam: { value: new THREE.Vector3() },
};
const seaMat = new THREE.ShaderMaterial({
  fog: false,
  uniforms: seaUniforms,
  vertexShader: `
    varying vec3 vWorld;
    void main(){
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: `
    varying vec3 vWorld;
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uCam;

    float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    float noise(vec2 p){
      vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      float a=hash(i), b=hash(i+vec2(1.0,0.0)), c=hash(i+vec2(0.0,1.0)), d=hash(i+vec2(1.0,1.0));
      return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
    }
    float fbm(vec2 p){
      float v=0.0, a=0.5;
      for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.07+vec2(13.7,7.3); a*=0.5; }
      return v;
    }

    void main(){
      vec3 V = normalize(uCam - vWorld);
      vec3 S = normalize(uSunDir);
      vec2 p = vWorld.xz;

      // wave slope field
      float e = 0.6;
      float n0 = fbm(p * 0.055 + vec2(uTime * 0.02, uTime * 0.013));
      float nx = fbm((p + vec2(e, 0.0)) * 0.055 + vec2(uTime * 0.02, uTime * 0.013));
      float nz = fbm((p + vec2(0.0, e)) * 0.055 + vec2(uTime * 0.02, uTime * 0.013));
      float m0 = fbm(p * 0.42 + vec2(-uTime * 0.09, uTime * 0.05));
      float mx = fbm((p + vec2(e * 0.25, 0.0)) * 0.42 + vec2(-uTime * 0.09, uTime * 0.05));
      float mz = fbm((p + vec2(0.0, e * 0.25)) * 0.42 + vec2(-uTime * 0.09, uTime * 0.05));
      vec3 N = normalize(vec3((n0 - nx) * 9.0 + (m0 - mx) * 2.2, 1.0, (n0 - nz) * 9.0 + (m0 - mz) * 2.2));

      vec3 R = reflect(-V, N);
      float rs = max(dot(R, S), 0.0);
      float spec = pow(rs, 1100.0) * 34.0 + pow(rs, 70.0) * 2.0 + pow(rs, 10.0) * 0.16;

      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
      vec3 deep = vec3(0.002, 0.035, 0.100);
      vec3 shallow = vec3(0.008, 0.090, 0.180);
      float towardSun = pow(max(dot(normalize(vec3(-V.x, 0.0, -V.z)), normalize(vec3(S.x, 0.0, S.z))), 0.0), 1.8);
      vec3 reflectCol = mix(vec3(0.14, 0.26, 0.50), vec3(1.00, 0.60, 0.30), towardSun * 0.95);
      vec3 col = mix(deep, shallow, smoothstep(0.2, 0.8, fbm(p * 0.05 + 21.0)));
      col = mix(col, reflectCol, clamp(0.06 + 0.72 * fres, 0.0, 1.0));
      col += vec3(1.00, 0.62, 0.28) * spec;
      float sparkleN = noise(p * 3.1 + vec2(uTime * 0.9, -uTime * 0.7));
      float sparkle = pow(rs, 3000.0) * 80.0 * (0.25 + 0.75 * sparkleN);
      col += vec3(1.00, 0.80, 0.50) * sparkle;

      // distance haze toward warm horizon
      float dist = length(uCam - vWorld);
      float haze = 1.0 - exp(-dist * 0.00026);
      col = mix(col, vec3(0.90, 0.72, 0.52), clamp(haze * 1.0, 0.0, 0.55));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), seaMat);
sea.rotation.x = -Math.PI / 2;
sea.position.set(0, -30, -700);
sea.frustumCulled = false;
scene.add(sea);

// ------------------------------------------------------------------ distant islands
{
  const islMat = new THREE.MeshBasicMaterial({ color: 0x5c6f80, fog: true });
  const islMat2 = new THREE.MeshBasicMaterial({ color: 0x7d8e9c, fog: true });
  const geos = [], geos2 = [];
  const rnd = mulberry32(4242);
  for (let i = 0; i < 7; i++) {
    const w = 90 + rnd() * 180, h = 14 + rnd() * 26, d = 60 + rnd() * 90;
    const g = new THREE.ConeGeometry(1, 1, 7, 1);
    g.scale(w, h, d);
    g.rotateY(rnd() * 6.28);
    g.translate(-450 + rnd() * 700, -29.0, -900 - rnd() * 500);
    geos.push(g);
  }
  for (let i = 0; i < 6; i++) {
    const w = 200 + rnd() * 300, h = 30 + rnd() * 40, d = 100 + rnd() * 160;
    const g = new THREE.ConeGeometry(1, 1, 6, 1);
    g.scale(w, h, d);
    g.rotateY(rnd() * 6.28);
    g.translate(-1200 + rnd() * 1800, -29.0, -1700 - rnd() * 800);
    geos2.push(g);
  }
  const m1 = new THREE.Mesh(mergeGeometries(geos, false), islMat);
  const m2 = new THREE.Mesh(mergeGeometries(geos2, false), islMat2);
  m1.frustumCulled = false; m2.frustumCulled = false;
  scene.add(m1, m2);
}

// layered mountain silhouettes across the bay
{
  const mkRidge = (z, amp, color, seed) => {
    const seg = 150, x0 = -1700, x1 = 900;
    const pos = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const x = x0 + (x1 - x0) * i / seg;
      const n = fbm2(x * 0.0035 + seed, seed * 3.1, 4);
      const y = -30 + amp * (0.32 + 0.68 * n) + amp * 0.22 * Math.sin(x * 0.008 + seed);
      pos.push(x, y, z, x, -50, z);
      if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, fog: true, side: THREE.DoubleSide }));
    m.frustumCulled = false;
    scene.add(m);
  };
  mkRidge(-900, 60, 0x33404c, 5);
  mkRidge(-1250, 100, 0x2a3542, 13);
  mkRidge(-1650, 145, 0x232d3a, 29);
}

// ------------------------------------------------------------------ cable-stayed bridge
// toll plaza gantry + Golden Gate style red suspension bridge
{
  const redSteel = new THREE.MeshStandardMaterial({ color: 0xa6331c, roughness: 0.55, metalness: 0.25 });
  const stripedMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture('#e8b52a', '#151515'), roughness: 0.6, metalness: 0.1 });
  const darkDeck = new THREE.MeshStandardMaterial({ color: 0x3b342d, roughness: 0.85 });

  // red gantry over the road with TOLL PLAZA sign
  {
    const z = -95, f = roadFrame(z);
    const colGeo = new THREE.BoxGeometry(0.7, 7.5, 0.7);
    for (const side of [-1, 1]) {
      const c = new THREE.Mesh(colGeo, redSteel);
      c.position.set(f.x + f.rx * side * 7.2, f.y + 3.75, f.z + f.rz * side * 7.2);
      scene.add(c);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.78, 2.2, 0.78), stripedMat);
      st.position.set(f.x + f.rx * side * 7.2, f.y + 1.1, f.z + f.rz * side * 7.2);
      scene.add(st);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(15.6, 1.0, 1.0), redSteel);
    beam.position.set(f.x, f.y + 7.5, f.z); beam.rotation.y = f.yaw;
    scene.add(beam);
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#12100e'; g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#e8b52a'; g.lineWidth = 6; g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#e8b52a'; g.font = 'bold 72px Bahnschrift, Segoe UI, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('TOLL PLAZA', 256, 68);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(f.x, f.y + 7.05, f.z + 0.55); sign.rotation.y = f.yaw;
    scene.add(sign);
  }

  // suspension bridge over the bay (left), towers close to the road
  const bridge = new THREE.Group();
  const BR_Z = -330, DECK_Y = -6.0;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(760, 2.6, 18), darkDeck);
  deck.position.set(-360, DECK_Y, BR_Z);
  bridge.add(deck);
  const towers = [-58, -190];
  const TOP = DECK_Y + 58;
  for (const px of towers) {
    for (const dz of [-6, 6]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(3.4, 62, 3.4), redSteel);
      leg.position.set(px, DECK_Y + 31, BR_Z + dz);
      bridge.add(leg);
    }
    for (const yy of [DECK_Y + 52, DECK_Y + 40, DECK_Y + 28]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 15), redSteel);
      beam.position.set(px, yy, BR_Z);
      bridge.add(beam);
    }
  }
  const pts = [];
  const aL = -760, aR = 30;
  const cableY = (x) => {
    if (x <= towers[0]) return DECK_Y + 2 + (TOP - DECK_Y - 2) * (x - aL) / (towers[0] - aL);
    if (x >= towers[1]) return DECK_Y + 2 + (TOP - DECK_Y - 2) * (aR - x) / (aR - towers[1]);
    const mid = (towers[0] + towers[1]) / 2, half = (towers[1] - towers[0]) / 2;
    const u = (x - mid) / half;
    return TOP - 13 * (1 - u * u);
  };
  for (const dz of [-6, 6]) {
    let prev = null;
    for (let i = 0; i <= 220; i++) {
      const x = aL + (aR - aL) * i / 220;
      const p = new THREE.Vector3(x, cableY(x), BR_Z + dz);
      if (prev) pts.push(prev, p);
      prev = p;
    }
    for (let x = aL + 12; x <= aR - 12; x += 8) {
      pts.push(new THREE.Vector3(x, cableY(x), BR_Z + dz), new THREE.Vector3(x, DECK_Y + 1.2, BR_Z + dz));
    }
  }
  const cg = new THREE.BufferGeometry().setFromPoints(pts);
  const cables = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xb84a2a, transparent: true, opacity: 0.9 }));
  bridge.add(cables);
  bridge.frustumCulled = false;
  scene.add(bridge);
}

// ------------------------------------------------------------------ palms
function buildPalmGeometry(seed) {
  const rnd = mulberry32(seed);
  const trunkGeo = new THREE.CylinderGeometry(0.10, 0.17, 8.2, 7, 8, true);
  const tp = trunkGeo.attributes.position;
  const bendX = 0.55 + rnd() * 0.5, bendZ = (rnd() - 0.5) * 0.7;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i) + 4.1, z = tp.getZ(i);
    const t = y / 8.2;
    tp.setXYZ(i, x + bendX * t * t, y, z + bendZ * t * t);
  }
  trunkGeo.computeVertexNormals();

  const fronds = [];
  const NF = 14 + Math.floor(rnd() * 5);
  for (let i = 0; i < NF; i++) {
    const az = (i / NF) * Math.PI * 2 + rnd() * 0.25;
    const elev = 0.18 + rnd() * 0.45;
    const len = 0.85 + rnd() * 0.35;
    const g = new THREE.PlaneGeometry(5.2 * len, 2.0, 8, 1);
    g.rotateX(-Math.PI / 2);   // plane in XZ, normal +Y
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k) + 2.6 * len;
      const z = p.getZ(k);
      p.setXYZ(k, x, -0.16 * x * x / (5.2 * len) * 2.6 - Math.abs(z) * 0.05, z);
    }
    g.translate(-2.6 * len, 0, 0);
    g.rotateZ(elev);
    g.rotateY(az);
    g.translate(bendX, 8.15, bendZ);
    fronds.push(g);
  }
  const frondGeo = mergeGeometries(fronds, false);
  return { trunkGeo, frondGeo };
}

const palmMat = new THREE.MeshStandardMaterial({
  map: frondTex, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.0,
  color: 0xffffff,
});
const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.95 });

// rocky islets with palms out in the bay (left of the bridge)
{
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x3d3d34, roughness: 0.98, metalness: 0.0, flatShading: true });
  const rnd = mulberry32(515);
  const islets = [
    { x: -330, z: -640, rx: 16, ry: 9, rz: 12 },
    { x: -420, z: -700, rx: 20, ry: 11, rz: 14 },
    { x: -270, z: -600, rx: 10, ry: 6, rz: 8 },
    { x: -500, z: -760, rx: 18, ry: 10, rz: 12 },
  ];
  const palmG = buildPalmGeometry(88);
  const isletFrondMat = new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.28, side: THREE.DoubleSide, roughness: 0.85, color: 0xffffff });
  for (const [i, it] of islets.entries()) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const pp = g.attributes.position;
    for (let k = 0; k < pp.count; k++) {
      const s = 0.8 + hash2(k * 1.3, i * 7.7) * 0.5;
      pp.setXYZ(k, pp.getX(k) * s, pp.getY(k) * s, pp.getZ(k) * s);
    }
    g.computeVertexNormals();
    g.scale(it.rx, it.ry, it.rz);
    g.translate(it.x, -30 + it.ry * 0.45, it.z);
    scene.add(new THREE.Mesh(g, rockMat));
    for (let k = 0; k < 3; k++) {
      const s = 0.35 + rnd() * 0.2;
      const x = it.x + (rnd() - 0.5) * it.rx * 0.8;
      const z = it.z + (rnd() - 0.5) * it.rz * 0.8;
      const y = -30 + it.ry * 0.78;
      const tr = new THREE.Mesh(palmG.trunkGeo, palmTrunkMat);
      tr.position.set(x, y, z); tr.scale.setScalar(s); tr.rotation.y = rnd() * 6.28;
      scene.add(tr);
      const cr = new THREE.Mesh(palmG.frondGeo, isletFrondMat);
      cr.position.set(x, y, z); cr.scale.setScalar(s); cr.rotation.y = tr.rotation.y;
      scene.add(cr);
    }
  }
}

{
  const variants = [buildPalmGeometry(11), buildPalmGeometry(29), buildPalmGeometry(53)];
  const rnd = mulberry32(818);
  const placements = [];
  for (let i = 0; i < 135; i++) {
    const z = 50 - i * 8.2 - rnd() * 4;
    const u = 11 + rnd() * 62;
    const s = 0.85 + rnd() * 0.5;
    placements.push({ z, u, s, rot: rnd() * 6.28, v: Math.floor(rnd() * 3) });
  }
  for (const [vi, v] of variants.entries()) {
    const sel = placements.filter(p => p.v === vi);
    if (!sel.length) continue;
    const trunks = new THREE.InstancedMesh(v.trunkGeo, palmTrunkMat, sel.length);
    const crowns = new THREE.InstancedMesh(v.frondGeo, palmMat, sel.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const sc = new THREE.Vector3();
    sel.forEach((p, i) => {
      const f = roadFrame(p.z);
      const x = f.x + f.rx * p.u, z = f.z + f.rz * p.u;
      const y = f.y + hillHeight(p.u, p.z) - 0.35;
      e.set(0, p.rot, 0); q.setFromEuler(e); sc.set(p.s, p.s, p.s);
      m4.compose(new THREE.Vector3(x, y, z), q, sc);
      trunks.setMatrixAt(i, m4); crowns.setMatrixAt(i, m4);
    });
    trunks.frustumCulled = false; crowns.frustumCulled = false;
    scene.add(trunks, crowns);
  }
}

// ------------------------------------------------------------------ trees
{
  const rnd = mulberry32(2323);
  function blob(scale, ox, oy, oz, seed) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.82 + hash2(i * 3.1 + seed, 7.7) * 0.34;
      p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * (0.85 + hash2(i * 1.7, 3.3 + seed) * 0.3), p.getZ(i) * s);
    }
    g.computeVertexNormals();
    g.scale(scale, scale * 0.9, scale);
    g.translate(ox, oy, oz);
    return g;
  }
  const base = mergeGeometries([
    blob(1.0, 0, 0.18, 0, 1.0),
    blob(0.66, 0.54, 0.02, 0.16, 2.0),
    blob(0.60, -0.48, 0.08, -0.20, 3.0),
    blob(0.50, 0.04, 0.52, -0.04, 4.0),
  ], false);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0.0, flatShading: false, envMapIntensity: 0.3 });
  const N = 1900;
  const inst = new THREE.InstancedMesh(base, mat, N);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const z = 78 - rnd() * 1150;
    const u = i < 640 ? 9.8 + Math.pow(rnd(), 0.7) * 40 : 13 + Math.pow(rnd(), 1.25) * 150;
    const f = roadFrame(z);
    const y = f.y + hillHeight(u, z);
    const sx = 0.8 + rnd() * 1.2, sy = 0.8 + rnd() * 1.1, sz = 0.8 + rnd() * 1.2;
    e.set(0, rnd() * 6.28, 0); q.setFromEuler(e); sc.set(sx, sy, sz);
    m4.compose(new THREE.Vector3(f.x + f.rx * u, y + sy * 0.42, f.z + f.rz * u), q, sc);
    inst.setMatrixAt(i, m4);
    const n = rnd();
    col.setHSL(0.20 + n * 0.10, 0.34 + rnd() * 0.16, 0.075 + rnd() * 0.085);
    inst.setColorAt(i, col);
  }
  inst.frustumCulled = false;
  scene.add(inst);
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

const hero = buildDetailedCar(0xa8000e, { lights: true, shadowTex, glowTex, jetTex });
scene.add(hero);

const aiDefs = [
  { color: 0x0a35b8, dist: 2.5, lane: 3.5, stripes: true, coolTail: true },
  { color: 0xc8900e, dist: 46, lane: 0.0 },
  { color: 0xa01012, dist: 92, lane: -3.4 },
  { color: 0x8a9198, dist: 140, lane: 3.4 },
  { color: 0x1c9a5a, dist: 190, lane: 0.0 },
];
const aiCars = aiDefs.map(d => {
  const g = buildDetailedCar(d.color, { stripes: d.stripes, coolTail: d.coolTail, shadowTex, glowTex });
  scene.add(g);
  return { ...d, group: g };
});

// ------------------------------------------------------------------ post
const composer = new EffectComposer(renderer);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));

const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.32, 0.25, 2.0);
composer.addPass(bloom);

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(W, H) },
    uTime: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime;
    varying vec2 vUv;
    void main(){
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * r2 * 0.010;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + off).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - off).b;

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.90, 1.00, 1.10), smoothstep(0.34, 0.0, l) * 0.55);
      col = mix(col, col * vec3(1.07, 1.00, 0.91), smoothstep(0.55, 1.15, l) * 0.55);

      col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.28);
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, 1.22);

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

// ------------------------------------------------------------------ HUD
const hudTimer = document.getElementById('timer');
const hudProgText = document.getElementById('progtext');
const hudProgFill = document.getElementById('progfill');
const hudProgDot = document.getElementById('progdot');
const hudSpeed = document.getElementById('speed');
const hudN2o = document.getElementById('n2ofill');

function fmtTimer(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec * 100) % 100);
  return `0${m}:${String(s).padStart(2, '0')}:${String(cs).padStart(2, '0')}`;
}

function updateHUD(t) {
  hudTimer.textContent = fmtTimer(1.83 + t);
  const prog = 22 + t * 7.5;
  hudProgText.textContent = `${Math.round(prog)} / 3200 M`;
  const frac = prog / 3200;
  hudProgFill.style.width = `${Math.max(6, frac * 100).toFixed(2)}%`;
  hudProgDot.style.left = `${Math.max(6, frac * 100).toFixed(2)}%`;
  const kmh = SPEED * 3.6 + Math.sin(t * 1.3) * 4.0;
  hudSpeed.textContent = String(Math.round(kmh));
  hudN2o.style.width = `${(78 - (t / 12) * 60).toFixed(1)}%`;
}

// ------------------------------------------------------------------ animation
const clockLike = { t: 0 };
function renderAt(t) {
  skyUniforms.uTime.value = t;
  seaUniforms.uTime.value = t;
  gradePass.uniforms.uTime.value = t;

  // smooth driving line: gentle lateral weave + speed breathing
  const carZ = -SPEED * t;
  const f = roadFrame(carZ);
  const weave = Math.sin(t * 0.9 + 0.5) * 0.10;
  const flowX = f.x + f.rx * weave;
  const flowZ = f.z + f.rz * weave;
  const bob = Math.sin(t * 2.4) * 0.004;
  hero.position.set(flowX, f.y + bob, flowZ);
  // body roll into the curve, tiny suspension bob (no buzz)
  const roll = Math.sin(t * 0.9 + 0.5) * 0.012;
  const pitch = Math.sin(t * 2.4 + 0.4) * 0.004;
  hero.rotation.set(pitch, f.yaw, roll);

  // camera: damped chase with slow drift, no high-frequency shake
  const camWeave = Math.sin(t * 0.6 + 0.2) * 0.06;
  const sx = Math.sin(t * 0.7) * 0.030;
  const sy = Math.sin(t * 0.55 + 1.1) * 0.012;
  const tx = flowX - f.tx * 7.4 + f.rx * (camWeave + sx);
  const ty = f.y + 1.42 + sy;
  const tz = flowZ - f.tz * 7.4 + f.rz * (camWeave + sx);
  camera.position.set(tx, ty, tz);
  const lx = flowX + f.tx * 12.0 + sx * 0.4;
  const ly = f.y + 0.42 + sy * 0.5;
  const lz = flowZ + f.tz * 12.0;
  camera.lookAt(lx, ly, lz);
  // speed FOV punch
  camera.fov = 44 + 7.0 * clamp(SPEED / 62, 0, 1);
  camera.updateProjectionMatrix();
  seaUniforms.uCam.value.copy(camera.position);

  // AI cars: smooth lanes with slight relative drift
  for (const ai of aiCars) {
    const z = carZ - ai.dist;
    const fa = roadFrame(z);
    const lane = ai.lane + Math.sin(t * 0.5 + ai.dist * 0.13) * 0.12;
    const ax = fa.x + fa.rx * lane;
    const az = fa.z + fa.rz * lane;
    ai.group.position.set(ax, fa.y + Math.sin(t * 1.8 + ai.dist) * 0.003, az);
    ai.group.rotation.set(0, fa.yaw, 0);
  }

  // exhaust jets: fast flame flicker, longer under throttle
  const jets = hero.userData.jets || [];
  for (let i = 0; i < jets.length; i++) {
    const j = jets[i];
    const ph = t * 34.0 + i * 2.1;
    const flick = 0.80 + 0.20 * Math.sin(ph) + 0.10 * Math.sin(ph * 2.3 + 0.7);
    const len = 1.05 + 0.30 * Math.sin(ph * 1.4 + 0.5);
    const wid = 0.92 + 0.18 * Math.sin(ph * 1.9);
    j.outer.scale.set(wid, len, 1);
    j.core.scale.set(wid * (0.9 + 0.12 * Math.sin(ph * 2.6 + 1.1)), len * (0.86 + 0.28 * Math.sin(ph * 3.1)), 1);
    j.outer.material.opacity = 0.85 * flick;
    j.core.material.opacity = 1.0 * flick;
  }

  updateHUD(t);
  composer.render();
}

// warm up shaders
renderAt(0);
window.renderAt = renderAt;
window.__dbg = { composer, bloom, sea, roadMat, hero, scene, camera, renderer, skyMat };
window.__ready = true;
window.__frames = () => renderer.info.render;
