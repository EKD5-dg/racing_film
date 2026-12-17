// track_props.js — procedural race atmosphere for Mt. Akina downhill pass.
// Start/finish gantries with animated start lights, waving flags & bunting, distance boards every 200 m,
// corner chevron boards, billboards, grandstand silhouettes, a warm road sheen ribbon and sun lens flare.
// All textures are Canvas2D; all geometry is merged / instanced into <= 15 extra draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function rng(seed) {
  let a = seed | 0;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ canvas helpers
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}
function fitText(g, text, cx, cy, maxW, size, weight, italic, fill, stroke) {
  const fam = '"Bahnschrift", "Arial Black", "Segoe UI", Impact, sans-serif';
  g.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${fam}`;
  const w = g.measureText(text).width;
  const s = w > maxW ? size * maxW / w : size;
  g.font = `${italic ? 'italic ' : ''}${weight} ${s}px ${fam}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (stroke) { g.lineJoin = 'round'; g.lineWidth = stroke.w; g.strokeStyle = stroke.c; g.strokeText(text, cx, cy); }
  g.fillStyle = fill;
  g.fillText(text, cx, cy);
}

// ------------------------------------------------------------------ textures
// 2x2 flag atlas: 0 checker, 1 red/white, 2 sunset yellow/black, 3 navy/cyan
function makeFlagAtlas() {
  const { c, g } = newCanvas(512, 512);
  const T = 256;
  const gloss = (x, y) => {
    const lg = g.createLinearGradient(x, y, x, y + T);
    lg.addColorStop(0, 'rgba(255,255,255,0.14)');
    lg.addColorStop(0.45, 'rgba(255,255,255,0.0)');
    lg.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = lg; g.fillRect(x, y, T, T);
  };
  // tile 0: checkered
  {
    const x = 0, y = 0;
    const n = 8, s = T / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = (i + j) % 2 === 0 ? '#f2eee2' : '#14151a';
      g.fillRect(x + i * s, y + j * s, s + 0.5, s + 0.5);
    }
    gloss(x, y);
  }
  // tile 1: crimson with white band + gold star mark
  {
    const x = T, y = 0;
    g.fillStyle = '#c2251c'; g.fillRect(x, y, T, T);
    g.fillStyle = '#f2eee2'; g.fillRect(x, y + T * 0.36, T, T * 0.16);
    g.fillStyle = '#e8b52a'; g.fillRect(x, y + T * 0.56, T, T * 0.05);
    g.fillStyle = '#f6f0e0';
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 === 0 ? T * 0.13 : T * 0.055;
      g.lineTo(x + T * 0.5 + Math.cos(a) * r, y + T * 0.18 + Math.sin(a) * r);
    }
    g.closePath(); g.fill();
    gloss(x, y);
  }
  // tile 2: sunset amber with charcoal chevrons
  {
    const x = 0, y = T;
    g.fillStyle = '#e8a922'; g.fillRect(x, y, T, T);
    g.fillStyle = '#e0661c'; g.fillRect(x, y + T * 0.72, T, T * 0.28);
    g.strokeStyle = '#191a1f'; g.lineWidth = 26; g.lineJoin = 'miter';
    for (let k = 0; k < 3; k++) {
      const oy = y + T * (0.14 + k * 0.30);
      g.beginPath();
      g.moveTo(x + T * 0.16, oy + T * 0.16);
      g.lineTo(x + T * 0.5, oy - T * 0.08);
      g.lineTo(x + T * 0.84, oy + T * 0.16);
      g.stroke();
    }
    gloss(x, y);
  }
  // tile 3: deep navy with cyan/white speed bars
  {
    const x = T, y = T;
    g.fillStyle = '#12365a'; g.fillRect(x, y, T, T);
    g.fillStyle = '#22a6c8'; g.fillRect(x, y + T * 0.58, T, T * 0.20);
    g.fillStyle = '#eef2f2'; g.fillRect(x, y + T * 0.80, T, T * 0.07);
    g.fillStyle = '#eef2f2';
    g.beginPath(); g.moveTo(x + T * 0.18, y + T * 0.42); g.lineTo(x + T * 0.62, y + T * 0.10); g.lineTo(x + T * 0.82, y + T * 0.10); g.lineTo(x + T * 0.38, y + T * 0.42); g.closePath(); g.fill();
    gloss(x, y);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 4x8 sign atlas (2048x2048, cells 512x256): 0-24 distance labels, 25-28 billboards, 29 right arrow, 30 left arrow, 31 FINISH
function makeSignAtlas(trackEn) {
  const TRACK_EN = trackEn || 'MT. AKINA';
  const TRACK_SHORT = TRACK_EN.replace(/^MT\.\s*/, '');
  const { c, g } = newCanvas(2048, 2048);
  const CW = 512, CH = 256;
  g.fillStyle = '#0c0d10'; g.fillRect(0, 0, 2048, 2048);
  const cell = (i, fn) => {
    const x = (i % 4) * CW, y = Math.floor(i / 4) * CH;
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, CW, CH); g.clip();
    fn(0, 0);
    g.restore();
  };
  // distance labels (every 200 m of the course)
  for (let i = 0; i < 25; i++) {
    const label = `${(i + 1) * 200}M`;
    cell(i, (x, y) => {
      g.fillStyle = '#15171d'; g.fillRect(x, y, CW, CH);
      const grd = g.createLinearGradient(0, 0, 0, CH);
      grd.addColorStop(0, 'rgba(255,255,255,0.08)'); grd.addColorStop(0.5, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = grd; g.fillRect(x, y, CW, CH);
      g.strokeStyle = '#e8b52a'; g.lineWidth = 9;
      roundRect(g, 12, 12, CW - 24, CH - 24, 16); g.stroke();
      g.fillStyle = '#e8b52a'; g.fillRect(30, 36, 12, CH - 72);
      fitText(g, label, CW / 2 + 8, CH / 2 + 4, CW - 110, 138, 700, true, '#f6efdc', { c: '#3a2a08', w: 10 });
      g.fillStyle = '#e8b52a'; g.font = 'bold 22px "Bahnschrift", "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    });
  }
  // billboard 25: MT. AKINA sunset ridge
  cell(25, () => {
    const grd = g.createLinearGradient(0, 0, 0, CH);
    grd.addColorStop(0, '#2c1d4e'); grd.addColorStop(0.45, '#b8321a'); grd.addColorStop(0.8, '#e08a26'); grd.addColorStop(1, '#ffc060');
    g.fillStyle = grd; g.fillRect(0, 0, CW, CH);
    g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(CW * 0.78, CH * 0.72, 56, 0, 7); g.fill();
    g.fillStyle = 'rgba(20,14,40,0.65)'; g.beginPath(); g.moveTo(0, CH); g.lineTo(0, CH * 0.82); g.lineTo(CW * 0.22, CH * 0.66); g.lineTo(CW * 0.44, CH * 0.86); g.lineTo(CW * 0.62, CH * 0.74); g.lineTo(CW, CH * 0.9); g.lineTo(CW, CH); g.fill();
    fitText(g, TRACK_EN, CW * 0.46, CH * 0.36, CW * 0.80, 112, 700, true, '#fff6e6', { c: '#4a1608', w: 12 });
    fitText(g, 'DOWNHILL PASS', CW * 0.46, CH * 0.68, CW * 0.62, 42, 600, true, '#ffe08a', { c: '#3a1408', w: 7 });
  });
  // billboard 26: NITRO ZONE
  cell(26, () => {
    g.fillStyle = '#06101c'; g.fillRect(0, 0, CW, CH);
    for (let i = -2; i < 14; i++) {
      g.fillStyle = i % 2 === 0 ? 'rgba(24,150,220,0.20)' : 'rgba(10,60,120,0.16)';
      g.beginPath(); g.moveTo(i * 56, CH); g.lineTo(i * 56 + 28, CH); g.lineTo(i * 56 + 96, 0); g.lineTo(i * 56 + 68, 0); g.fill();
    }
    g.strokeStyle = '#3fd8ff'; g.lineWidth = 10; roundRect(g, 14, 14, CW - 28, CH - 28, 18); g.stroke();
    // bolt
    g.fillStyle = '#ffd21e';
    g.beginPath();
    g.moveTo(98, 38); g.lineTo(46, 132); g.lineTo(84, 132); g.lineTo(64, 218); g.lineTo(132, 112); g.lineTo(92, 112); g.lineTo(120, 38); g.closePath(); g.fill();
    fitText(g, 'NITRO', CW * 0.60, CH * 0.42, CW * 0.58, 126, 700, true, '#eafaff', { c: '#0a3a66', w: 12 });
    fitText(g, 'ZONE', CW * 0.62, CH * 0.76, CW * 0.44, 62, 700, true, '#4fe0ff', { c: '#06223c', w: 8 });
  });
  // billboard 27: AKINA GP
  cell(27, () => {
    g.fillStyle = '#f2e2c2'; g.fillRect(0, 0, CW, CH);
    g.fillStyle = '#b8321c'; g.fillRect(0, 0, CW, 34); g.fillRect(0, CH - 34, CW, 34);
    g.fillStyle = '#1b1d24'; g.fillRect(0, 34, 42, CH - 68); g.fillRect(CW - 42, 34, 42, CH - 68);
    fitText(g, TRACK_SHORT + ' GP', CW / 2, CH * 0.44, CW * 0.78, 112, 700, true, '#1b1d24', null);
    fitText(g, 'ROUND 7  ·  TOUGE CIRCUIT', CW / 2, CH * 0.74, CW * 0.72, 34, 600, true, '#8c2514', null);
  });
  // billboard 28: TURBO
  cell(28, () => {
    g.fillStyle = '#121318'; g.fillRect(0, 0, CW, CH);
    g.strokeStyle = '#e8a922'; g.lineWidth = 34;
    for (let i = -1; i < 8; i++) {
      g.beginPath(); g.moveTo(i * 96, CH + 20); g.lineTo(i * 96 + 130, -20); g.stroke();
    }
    g.fillStyle = 'rgba(12,13,16,0.86)'; g.fillRect(70, 46, CW - 140, CH - 92);
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(70, 46, CW - 140, CH - 92);
    fitText(g, 'TURBO', CW / 2, CH * 0.44, CW * 0.62, 122, 700, true, '#fff4e0', null);
    fitText(g, TRACK_SHORT + ' DOWNHILL SERIES', CW / 2, CH * 0.72, CW * 0.60, 34, 600, true, '#e8b52a', null);
  });
  // 13: arrows right, 14: arrows left
  const arrowCell = (idx, dir) => {
    cell(idx, () => {
      g.fillStyle = '#0f1014'; g.fillRect(0, 0, CW, CH);
      g.strokeStyle = '#e8b52a'; g.lineWidth = 12; roundRect(g, 12, 12, CW - 24, CH - 24, 14); g.stroke();
      g.strokeStyle = '#f0b41e'; g.lineWidth = 34; g.lineJoin = 'miter'; g.lineCap = 'butt';
      for (let k = 0; k < 3; k++) {
        const cx = CW * (0.26 + k * 0.24);
        g.beginPath();
        if (dir > 0) { g.moveTo(cx - 44, 52); g.lineTo(cx + 26, CH / 2); g.lineTo(cx - 44, CH - 52); }
        else { g.moveTo(cx + 44, 52); g.lineTo(cx - 26, CH / 2); g.lineTo(cx + 44, CH - 52); }
        g.stroke();
      }
    });
  };
  arrowCell(29, 1); arrowCell(30, -1);
  // 31: FINISH banner
  cell(31, () => {
    const n = 16, s = CH / 4;
    for (let i = 0; i < n * 2; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 === 0 ? '#f2eee2' : '#14151a';
      g.fillRect(i * s * 2 > CW ? CW : i * s, j * s, s * 2 + 1, s + 1);
    }
    g.fillStyle = 'rgba(10,11,14,0.82)'; g.fillRect(70, 44, CW - 140, CH - 88);
    g.strokeStyle = '#e8b52a'; g.lineWidth = 8; g.strokeRect(70, 44, CW - 140, CH - 88);
    fitText(g, 'FINISH', CW / 2, CH / 2 + 2, CW * 0.56, 126, 700, true, '#ffd21e', null);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function makeCheckerTexture() {
  const { c, g } = newCanvas(64, 64);
  g.fillStyle = '#f0ece0'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#15161b'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  // subtle weave
  g.fillStyle = 'rgba(0,0,0,0.06)';
  for (let i = 0; i < 64; i += 8) g.fillRect(0, i, 64, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function makeStripeTexture() {
  const { c, g } = newCanvas(64, 64);
  g.fillStyle = '#e8b52a'; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#151515'; g.lineWidth = 12;
  for (let x = -96; x < 160; x += 26) {
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 64, 64); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeFlareGlowTexture() {
  const { c, g } = newCanvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,238,196,0.72)');
  grd.addColorStop(0.45, 'rgba(255,176,96,0.26)');
  grd.addColorStop(0.75, 'rgba(255,130,60,0.07)');
  grd.addColorStop(1, 'rgba(255,110,40,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlareStreakTexture() {
  const { c, g } = newCanvas(256, 64);
  g.clearRect(0, 0, 256, 64);
  g.save(); g.translate(128, 32); g.scale(1, 0.24);
  const grd = g.createRadialGradient(0, 0, 0, 0, 0, 126);
  grd.addColorStop(0, 'rgba(255,244,220,0.95)');
  grd.addColorStop(0.25, 'rgba(255,206,140,0.55)');
  grd.addColorStop(0.62, 'rgba(255,150,80,0.14)');
  grd.addColorStop(1, 'rgba(255,120,50,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(0, 0, 126, 0, 7); g.fill();
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlareRingTexture() {
  const { c, g } = newCanvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0.0, 'rgba(255,170,110,0)');
  grd.addColorStop(0.58, 'rgba(255,160,100,0)');
  grd.addColorStop(0.72, 'rgba(255,190,130,0.22)');
  grd.addColorStop(0.82, 'rgba(255,150,90,0.34)');
  grd.addColorStop(0.92, 'rgba(255,110,70,0.10)');
  grd.addColorStop(1.0, 'rgba(255,90,60,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------------ geometry helpers
const _col = new THREE.Color();
function tint(geo, hex) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  _col.set(hex);
  for (let i = 0; i < n; i++) { arr[i * 3] = _col.r; arr[i * 3 + 1] = _col.g; arr[i * 3 + 2] = _col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// ------------------------------------------------------------------ main factory
export function createTrackProps(scene, opts) {
  const { roadFrame, terrainAt, sunDir, camera } = opts;
  const COURSE_LEN = opts.courseLen || 1920;      // start -> finish line (m)
  const GATE_Z = opts.gateZ || [];                // checkpoint gantry positions (shared with game.js)
  const TRACK_EN = opts.trackEn || 'MT. AKINA';
  const TRACK_SHORT = TRACK_EN.replace(/^MT\.\s*/, '');

  // private frame copy (roadFrame returns a shared object)
  const F = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, rx: 0, rz: 0, yaw: 0 };
  function frameAt(z) {
    const f = roadFrame(z);
    F.x = f.x; F.y = f.y; F.z = f.z; F.tx = f.tx; F.ty = f.ty; F.tz = f.tz; F.rx = f.rx; F.rz = f.rz; F.yaw = f.yaw;
    return F;
  }
  function frameMatrix(f) {
    const m = new THREE.Matrix4().makeRotationY(f.yaw);
    m.setPosition(f.x, f.y, f.z);
    return m;
  }
  function applyFrame(geo, f) { geo.applyMatrix4(frameMatrix(f)); return geo; }
  // world point: lat (right +), up (above road), back (toward oncoming cars)
  function roadPoint(f, lat, up, back) {
    return [f.x + f.rx * lat - f.tx * (back || 0), f.y + up, f.z + f.rz * lat - f.tz * (back || 0)];
  }

  const R = rng(90210);

  // ============================================================ materials
  const structMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.7 });
  const stripeMat = new THREE.MeshStandardMaterial({ map: makeStripeTexture(), roughness: 0.55, metalness: 0.15, envMapIntensity: 0.5 });
  const checkerMat = new THREE.MeshStandardMaterial({ map: makeCheckerTexture(), roughness: 0.52, metalness: 0.05, envMapIntensity: 0.6, side: THREE.DoubleSide });
  const lensMat = new THREE.MeshBasicMaterial({ color: 0x330806, fog: false });
  const flagAtlasTex = makeFlagAtlas();
  const signAtlasTex = makeSignAtlas(opts.trackEn);
  const signMat = new THREE.MeshBasicMaterial({ map: signAtlasTex, color: 0xffffff, side: THREE.DoubleSide, fog: true });
  signMat.color.setRGB(1.12, 1.06, 0.98);
  const standMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02, envMapIntensity: 0.3 });

  // geometry collectors
  const steelGeos = [];     // vertex-colored structures (gantries, posts, poles, housings)
  const stripeGeos = [];    // textured striped column bases
  const checkerGeos = [];   // checkered banners
  const lensGeos = [];      // start light lenses (emissive)
  const signGeos = [];      // all sign/billboard/arrow panels (one atlas)
  const standGeos = [];     // grandstands (vertex colors)

  function addSteel(geo, hex) { steelGeos.push(tint(geo, hex)); }
  function boxAt(f, w, h, d, x, y, z, hex, opt) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (opt) {
      if (opt.rx) g.rotateX(opt.rx);
      if (opt.rz) g.rotateZ(opt.rz);
      if (opt.ry) g.rotateY(opt.ry);
    }
    g.translate(x, y, z);
    applyFrame(g, f);
    addSteel(g, hex);
    return g;
  }

  // ============================================================ sign quads (atlas cells, 4x4)
  function cellQuad(w, h, cellIdx) {
    const g = new THREE.PlaneGeometry(w, h, 1, 1);
    const uv = g.attributes.uv;
    const cols = 4, rows = 8;
    const c = cellIdx % cols, r = Math.floor(cellIdx / cols);
    const u0 = c / cols, du = 1 / cols, vTop = 1 - r / rows, dv = 1 / rows;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * du, vTop - dv + uv.getY(i) * dv);
    return g;
  }
  function addSignPanel(f, lat, y, w, h, cellIdx, backOff) {
    const bo = backOff || 0;
    const g = cellQuad(w, h, cellIdx);
    g.rotateY(f.yaw);
    g.translate(f.x + f.rx * lat - f.tx * bo, f.y + y, f.z + f.rz * lat - f.tz * bo);
    return g;
  }

  // checker banner helper: quad hanging under a gantry beam, local frame -> road frame
  function addCheckerBanner(f, yCenter, w, h, rows) {
    const g = new THREE.PlaneGeometry(w, h, 1, 1);
    const uv = g.attributes.uv;
    const n = Math.max(2, Math.round(w / (h / rows)));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * n, uv.getY(i) * rows);
    g.translate(0, yCenter, 0);
    applyFrame(g, f);
    checkerGeos.push(g);
    // thin back-side plane slightly behind so the banner reads from the far side too
    const g2 = new THREE.PlaneGeometry(w, h, 1, 1);
    const uv2 = g2.attributes.uv;
    for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) * n, uv2.getY(i) * rows);
    g2.rotateY(Math.PI);
    g2.translate(0, yCenter, -0.03);
    applyFrame(g2, f);
    checkerGeos.push(g2);
  }

  // ============================================================ flags
  const flagSpecs = [];
  // pole flags: hoist edge is vertical at the pole, flying outward (away from the road)
  // fv = fly direction * width, waveDir = road forward (flag plane faces oncoming traffic)
  function addPoleFlag(f, lat, back, poleBaseY, poleTopY, w, h, side, tile, amp) {
    const p = roadPoint(f, lat, 0, back);
    const fx = p[0], fz = p[2];
    const fwdX = f.tx, fwdZ = f.tz;
    const rl = Math.hypot(f.rx, f.rz) || 1;
    const outX = (f.rx / rl) * side, outZ = (f.rz / rl) * side;
    const fl = Math.hypot(fwdX, fwdZ) || 1;
    const ax = fwdX / fl, az = fwdZ / fl;
    flagSpecs.push({
      ox: fx, oy: f.y + poleTopY - 0.10, oz: fz,
      hv: [0, -h, 0], fv: [outX * w, 0, outZ * w],
      wave: [ax * amp, 0, az * amp], tile, phase: R() * 6.283, na: 3, nb: 8,
    });
    return { x: fx, z: fz, baseY: f.y + poleBaseY, topY: f.y + poleTopY + 0.05 };
  }
  // free-standing hanging banner (hoist across the top, hanging down)
  function addHangBanner(x, yTop, z, w, h, tile, amp, phase) {
    flagSpecs.push({
      ox: x - w / 2, oy: yTop, oz: z,
      hv: [w, 0, 0], fv: [0, -h, 0],
      wave: [0, 0, amp], tile, phase: phase === undefined ? R() * 6.283 : phase, na: 3, nb: 10,
    });
  }

  // ============================================================ start gantry (at the start line, facing the grid)
  const Z_START = -1.5;
  {
    const f = frameAt(Z_START);
    // columns (full height, with striped sleeves overlapping the base)
    for (const s of [-1, 1]) {
      boxAt(f, 0.55, 7.35, 0.55, s * 8.6, 3.075, 0, 0xa6331c);
    }
    // cross beam
    boxAt(f, 17.9, 0.62, 0.55, 0, 6.85, 0, 0xa6331c);
    // small roof truss accents
    boxAt(f, 17.2, 0.16, 0.30, 0, 7.28, 0, 0x8c2a17);
    // 3 start light boxes hanging on the front of the checker banner
    for (const lx of [-1.75, 0, 1.75]) {
      boxAt(f, 1.42, 0.84, 0.42, lx, 5.62, 0.42, 0x14161b);
      boxAt(f, 1.50, 0.10, 0.52, lx, 6.08, 0.46, 0x0e1014); // visor
      for (const sx of [-0.34, 0.34]) {
        const cg = new THREE.CircleGeometry(0.165, 18);
        cg.translate(lx + sx, 5.60, 0.645);
        applyFrame(cg, f);
        lensGeos.push(cg);
      }
    }
    // checker banner under beam
    addCheckerBanner(f, 6.04, 17.3, 0.98, 2);
    // striped bases as separate textured mesh (local boxes -> frame)
    for (const s of [-1, 1]) {
      const sg = new THREE.BoxGeometry(0.70, 2.1, 0.70);
      sg.translate(s * 8.6, 0.88, 0);
      applyFrame(sg, f);
      stripeGeos.push(sg);
    }
    // side colors / pennant poles: two feather flags each side + one small vertical color flag on columns
    for (const s of [-1, 1]) {
      const lat = s * 9.9;
      const pl = addPoleFlag(f, lat, 1.3, -0.7, 4.5, 0.74, 2.4, s, s > 0 ? 1 : 3, 0.26);
      const cg = new THREE.CylinderGeometry(0.055, 0.065, pl.topY - pl.baseY, 7);
      cg.translate(pl.x, (pl.topY + pl.baseY) / 2, pl.z);
      addSteel(cg, 0xd6d0c2);
      const lat2 = s * 10.95;
      const pl2 = addPoleFlag(f, lat2, -1.6, -0.7, 3.9, 0.66, 2.15, s, s > 0 ? 2 : 1, 0.24);
      const cg2 = new THREE.CylinderGeometry(0.05, 0.06, pl2.topY - pl2.baseY, 7);
      cg2.translate(pl2.x, (pl2.topY + pl2.baseY) / 2, pl2.z);
      addSteel(cg2, 0xd6d0c2);
    }
  }

  // ============================================================ finish arch (12 m past the finish line)
  const Z_FIN = -(COURSE_LEN + 12);
  {
    const f = frameAt(Z_FIN);
    for (const s of [-1, 1]) {
      boxAt(f, 0.62, 8.5, 0.62, s * 8.5, 3.5, 0, 0xa6331c);
      const sg = new THREE.BoxGeometry(0.78, 2.3, 0.78);
      sg.translate(s * 8.5, 0.95, 0);
      applyFrame(sg, f);
      stripeGeos.push(sg);
    }
    boxAt(f, 18.0, 0.70, 0.60, 0, 7.50, 0, 0xa6331c);
    boxAt(f, 17.2, 0.16, 0.32, 0, 7.96, 0, 0x8c2a17);
    addCheckerBanner(f, 6.60, 17.4, 1.25, 2);
    // FINISH text board in the middle of the arch (cell 15)
    signGeos.push(addSignPanel(f, 0, 5.25, 5.4, 0.78, 31, 0.42));
    // two big pennant flags behind the arch corners
    for (const s of [-1, 1]) {
      const pl = addPoleFlag(f, s * 9.8, -1.4, -0.8, 5.4, 0.95, 3.0, s, s > 0 ? 1 : 2, 0.3);
      const cg = new THREE.CylinderGeometry(0.06, 0.075, pl.topY - pl.baseY, 7);
      cg.translate(pl.x, (pl.topY + pl.baseY) / 2, pl.z);
      addSteel(cg, 0xd6d0c2);
    }
  }

  // ============================================================ distance boards every 200 m (right side)
  const gantryZ = [...GATE_Z, Z_START, Z_FIN];
  const DIST_BOARDS = Math.floor(COURSE_LEN / 200);
  for (let i = 0; i < DIST_BOARDS; i++) {
    const L = (i + 1) * 200;
    const z = -L;
    if (L > COURSE_LEN - 30) continue;                          // no board right on the finish line
    if (gantryZ.some((gz) => Math.abs(gz - z) < 12)) continue;  // no board stacked under a checkpoint gantry
    const f = frameAt(z);
    const lat = 8.75;
    const pg = new THREE.BoxGeometry(0.14, 3.0, 0.14);
    pg.translate(lat, 0.85, 0);
    applyFrame(pg, f);
    addSteel(pg, 0x4d545c);
    signGeos.push(addSignPanel(f, lat, 2.28, 2.35, 1.0, i));
  }

  // ============================================================ billboards (right side, hillside)
  const BILL_Z = [];
  for (let z = -130; z > -(COURSE_LEN - 140); z -= 380) BILL_Z.push(z);
  const distBoardZ = [];
  for (let i = 1; i * 200 <= COURSE_LEN; i++) distBoardZ.push(-i * 200);
  BILL_Z.forEach((z, i) => {
    const f = frameAt(z);
    const lat = 10.9, w = 5.6, h = 2.45, cy = 4.65;
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.2, 5.6, 0.2);
      g.translate(lat + s * 1.9, 2.15, 0);
      applyFrame(g, f);
      addSteel(g, 0x565d66);
    }
    const bg = new THREE.BoxGeometry(w + 0.18, h + 0.18, 0.16);
    bg.translate(lat, cy, 0);
    applyFrame(bg, f);
    addSteel(bg, 0x1c1e23);
    signGeos.push(addSignPanel(f, lat, cy, w, h, 25 + (i % 4), 0.10));
  });

  // ============================================================ corner chevron arrow boards (outside of turns)
  {
    const samples = [];
    for (let z = -20; z >= -(COURSE_LEN - 110); z -= 8) samples.push(z);
    const inFinishZone = (z) => z < -(COURSE_LEN - 114);
    const nearList = (z, list, r) => list.some((zz) => Math.abs(z - zz) < r);
    const yawAt = (z) => frameAt(z).yaw;
    const arrows = [];
    for (const z of samples) {
      if (inFinishZone(z)) continue;
      const k = yawAt(z + 15) - yawAt(z - 15); // + = right turn
      arrows.push({ z, k });
    }
    // group contiguous corner zones
    let i = 0;
    while (i < arrows.length) {
      if (Math.abs(arrows[i].k) < 0.085) { i++; continue; }
      const sgn = Math.sign(arrows[i].k);
      let j = i;
      while (j + 1 < arrows.length && Math.sign(arrows[j + 1].k) === sgn && Math.abs(arrows[j + 1].k) >= 0.05) j++;
      const zStartZone = arrows[i].z, zEndZone = arrows[j].z;
      const count = Math.min(5, Math.max(2, Math.round((zStartZone - zEndZone) / 11)));
      for (let n = 0; n < count; n++) {
        const z = lerp(zStartZone - 4, zEndZone + 4, count === 1 ? 0.5 : n / (count - 1));
        if (nearList(z, gantryZ, 9)) continue;
        const outside = -sgn;              // outside of a right turn is left (-1)
        const lat = outside * 8.55;
        if (outside > 0) {
          if (nearList(z, BILL_Z, 13)) continue; // keep clear of billboards
          if (nearList(z, distBoardZ, 8)) continue;
        }
        const f = frameAt(z);
        // post
        const pg = new THREE.BoxGeometry(0.14, outside < 0 ? 3.6 : 2.2, 0.14);
        pg.translate(lat, outside < 0 ? -0.62 : 0.32, 0);
        applyFrame(pg, f);
        addSteel(pg, 0x4d545c);
        // panel
        signGeos.push(addSignPanel(f, lat, 1.62, 1.95, 1.2, sgn > 0 ? 29 : 30, 0.10));
        // small backing plate so the panel reads from behind as well
        const bp = new THREE.BoxGeometry(2.05, 1.3, 0.08);
        bp.translate(lat, 1.62, -0.02);
        applyFrame(bp, f);
        addSteel(bp, 0x1c1e23);
      }
      i = j + 1;
    }
  }

  // ============================================================ roadside feather flags along the whole track
  {
    const tiles = [1, 2, 3];
    let idx = 0;
    for (let z = -96; z > -(COURSE_LEN - 130); z -= 146) {
      if (gantryZ.some((g) => Math.abs(z - g) < 14)) continue;
      const side = (idx % 2 === 0) ? 1 : -1;
      const f = frameAt(z);
      const lat = side > 0 ? 8.65 : -7.62;
      const pl = addPoleFlag(f, lat, 0, side > 0 ? -0.7 : -1.5, side > 0 ? 3.9 : 3.7, 0.68, 2.15, side, tiles[idx % 3], 0.25);
      const cg = new THREE.CylinderGeometry(0.05, 0.062, pl.topY - pl.baseY, 7);
      cg.translate(pl.x, (pl.topY + pl.baseY) / 2, pl.z);
      addSteel(cg, 0xc9c3b6);
      idx++;
    }
  }

  // ============================================================ finish zone: checkered flag array (both sides)
  {
    const tiles = 0;
    for (let z = -(COURSE_LEN - 104), n = 0; z >= -(COURSE_LEN + 38); z -= 5.6, n++) {
      const f = frameAt(z);
      // right side: poles on the verge
      {
        const pl = addPoleFlag(f, 8.55, 0, -0.8, 3.4, 1.12, 0.74, 1, tiles, 0.34);
        const cg = new THREE.CylinderGeometry(0.055, 0.07, pl.topY - pl.baseY, 7);
        cg.translate(pl.x, (pl.topY + pl.baseY) / 2, pl.z);
        addSteel(cg, 0xe2dccc);
      }
      // left side: poles planted into the cliff lip behind the guardrail
      {
        const pl = addPoleFlag(f, -7.62, 0, -1.7, 3.35, 1.0, 0.66, -1, tiles, 0.30);
        const cg = new THREE.CylinderGeometry(0.055, 0.07, pl.topY - pl.baseY, 7);
        cg.translate(pl.x, (pl.topY + pl.baseY) / 2, pl.z);
        addSteel(cg, 0xe2dccc);
      }
    }
  }

  // ============================================================ grandstands (silhouettes + striped roofs)
  {
    const addStand = (zc, latC, depth, lenZ, baseRel, topRel, ring) => {
      const f = frameAt(zc);
      const M = frameMatrix(f);
      const toward = -Math.sign(latC); // local x direction toward the road
      const add = (geo, hex) => { geo.translate(latC, 0, 0); geo.applyMatrix4(M); standGeos.push(tint(geo, hex)); };
      // body block (extends below terrain so it never floats)
      { const g = new THREE.BoxGeometry(depth, topRel - baseRel, lenZ); g.translate(0, (topRel + baseRel) / 2, 0); add(g, 0x35302c); }
      // shadowed under-roof band on the road-facing side
      { const g = new THREE.BoxGeometry(0.16, 1.7, lenZ - 0.4); g.translate(toward * (depth / 2 + 0.04), topRel - 1.85, 0); add(g, 0x171411); }
      // muted gold fascia
      { const g = new THREE.BoxGeometry(0.22, 0.82, lenZ + 0.1); g.translate(toward * (depth / 2 + 0.08), topRel - 0.48, 0); add(g, 0xa87c1e); }
      // spectator strip (muted warm/cool blocks just under the fascia)
      const segs = Math.max(6, Math.round(lenZ / 4.4));
      for (let k = 0; k < segs; k++) {
        const zz = -lenZ / 2 + (k + 0.5) * (lenZ / segs);
        const g = new THREE.BoxGeometry(0.2, 0.95, lenZ / segs - 0.5);
        g.translate(toward * (depth / 2 + 0.12), topRel - 3.60, zz);
        add(g, ring[k % 4]);
      }
      // striped canopy roof (alternating panels), slightly tilted up toward the hill side
      const nSeg = 8;
      const segLen = lenZ / nSeg;
      for (let k = 0; k < nSeg; k++) {
        const g = new THREE.BoxGeometry(depth * 1.24, 0.22, segLen - 0.05);
        g.rotateZ(-toward * 0.12);
        g.translate(toward * 1.6, topRel + 0.72, -lenZ / 2 + (k + 0.5) * segLen);
        add(g, k % 2 === 0 ? 0xc9bfa8 : 0x8f3326);
      }
      // canopy support posts
      for (let k = 0; k < 5; k++) {
        const zz = -lenZ / 2 + 1.5 + k * (lenZ - 3) / 4;
        const g = new THREE.BoxGeometry(0.24, 0.75, 0.24);
        g.translate(toward * (depth / 2 - 0.35), topRel + 0.26, zz);
        add(g, 0x6f6a60);
      }
    };
    const crowd = [0x5c382c, 0x37405a, 0x8c7a4c, 0x46394c];
    // right hillside stands (pulled back onto the slope)
    addStand(-(COURSE_LEN - 142), 15.8, 5.0, 26, -2.6, 4.3, crowd);
    addStand(-(COURSE_LEN + 12), 16.0, 5.0, 28, -2.6, 4.7, crowd);
    addStand(-(COURSE_LEN + 84), 15.8, 5.0, 26, -2.6, 4.3, crowd);
    // valley-side terrace stand on the left of the run-off straight (tall piers reach the slope)
    addStand(-(COURSE_LEN + 120), -15.0, 4.8, 26, -6.5, 3.9, crowd);
  }

  // ============================================================ build merged meshes
  const group = new THREE.Group();
  group.name = 'trackProps';
  const disposables = [];
  function addMerged(geos, material, name) {
    if (!geos.length) return null;
    const merged = mergeGeometries(geos, false);
    disposables.push(...geos, merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }
  addMerged(steelGeos, structMat, 'props-steel');
  addMerged(stripeGeos, stripeMat, 'props-striped');
  addMerged(checkerGeos, checkerMat, 'props-checker');
  addMerged(lensGeos, lensMat, 'props-lens');
  addMerged(signGeos, signMat, 'props-signs');
  addMerged(standGeos, standMat, 'props-stands');

  // ---- flags mesh (single ShaderMaterial with vertex wave)
  let flagMesh = null;
  {
    const pos = [], uv = [], aWave = [], aPhase = [], aWeight = [], idx = [];
    const cols = 2;
    for (const s of flagSpecs) {
      const base = pos.length / 3;
      const c = s.tile % cols, r = Math.floor(s.tile / cols);
      const u0 = c / cols, v0 = 1 - (r + 1) / cols, du = 1 / cols, dv = 1 / cols; // canvas rows top->bottom, v flipped
      for (let a = 0; a <= s.na; a++) {
        const ta = a / s.na;
        for (let b = 0; b <= s.nb; b++) {
          const tb = b / s.nb;
          pos.push(
            s.ox + s.hv[0] * ta + s.fv[0] * tb,
            s.oy + s.hv[1] * ta + s.fv[1] * tb,
            s.oz + s.hv[2] * ta + s.fv[2] * tb
          );
          // texture: x along free direction (b), y along hoist (a) within tile
          uv.push(u0 + tb * du, v0 + (1 - ta) * dv * 1.0);
          aWave.push(s.wave[0], s.wave[1], s.wave[2]);
          aPhase.push(s.phase);
          aWeight.push(tb);
        }
      }
      const row = s.nb + 1;
      for (let a = 0; a < s.na; a++) {
        for (let b = 0; b < s.nb; b++) {
          const i0 = base + a * row + b, i1 = i0 + 1, i2 = i0 + row, i3 = i2 + 1;
          idx.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aWave', new THREE.Float32BufferAttribute(aWave, 3));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(aPhase, 1));
    g.setAttribute('aWeight', new THREE.Float32BufferAttribute(aWeight, 1));
    g.setIndex(idx);
    const flagMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uMap: { value: flagAtlasTex } },
      side: THREE.DoubleSide,
      vertexShader: `
        attribute vec3 aWave;
        attribute float aPhase;
        attribute float aWeight;
        uniform float uTime;
        varying vec2 vUv;
        varying float vShade;
        varying float vRim;
        void main() {
          vec3 p = position;
          float w = aWeight;
          float ph = aPhase;
          float s1 = sin(uTime * 4.4 + ph + w * 4.0);
          float s2 = sin(uTime * 8.6 + ph * 1.9 + w * 9.5);
          float s3 = sin(uTime * 2.1 + ph * 0.7 + w * 2.2);
          float amp = w * (0.62 * s1 + 0.24 * s2) + w * w * 0.32 * s3;
          p += aWave * amp;
          p.y -= w * w * (0.06 + 0.05 * s2) * length(aWave) * 3.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          vUv = uv;
          vShade = 0.76 + 0.36 * (0.5 + 0.5 * s1 * cos(w * 4.6 + uTime * 4.4 + ph));
          vRim = w * (0.5 + 0.5 * s2);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec2 vUv;
        varying float vShade;
        varying float vRim;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          vec3 col = t.rgb * vShade * vec3(1.05, 0.97, 0.88);
          col += vec3(1.0, 0.56, 0.24) * 0.17 * vRim;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    flagMesh = new THREE.Mesh(g, flagMat);
    flagMesh.frustumCulled = false;
    flagMesh.name = 'props-flags';
    group.add(flagMesh);
  }

  // ============================================================ road sheen ribbon (additive warm reflections)
  let sheenMat = null;
  {
    const z0 = 46, z1 = -(COURSE_LEN + 200), step = 8, cols = 7;
    const rows = Math.ceil((z0 - z1) / step) + 1;
    const pos = [], sheen = [], idx = [];
    for (let r = 0; r < rows; r++) {
      const z = z0 - r * step;
      const f = frameAt(z);
      const fx = f.x, fy = f.y, fz = f.z, frx = f.rx, frz = f.rz;
      const yA = frameAt(z + 15).yaw, yB = frameAt(z - 15).yaw;
      const k = clamp(-(yB - yA) / 0.16, -1, 1); // +1 right turn
      for (let c = 0; c < cols; c++) {
        const t = c / (cols - 1);
        const uLat = t * 2 - 1;
        const lat = uLat * 5.38;
        pos.push(fx + frx * lat, fy + 0.032, fz + frz * lat);
        const outside = clamp(-k * uLat, 0, 1);
        const sh = 0.30 + 0.58 * outside * (0.45 + 0.55 * Math.abs(k)) + 0.24 * uLat * uLat;
        sheen.push(clamp(sh, 0, 1.15));
      }
      if (r < rows - 1) {
        for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c, b = a + cols;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSheen', new THREE.Float32BufferAttribute(sheen, 1));
    g.setIndex(idx);
    sheenMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir },
        uCam: { value: new THREE.Vector3() },
      },
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: `
        attribute float aSheen;
        varying vec3 vWorld;
        varying float vSheen;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          vSheen = aSheen;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uCam;
        varying vec3 vWorld;
        varying float vSheen;
        void main() {
          vec2 p = vWorld.xz;
          float n1 = sin(p.x * 0.93 + p.y * 0.37 + uTime * 0.45);
          float n2 = sin(p.x * 2.17 - p.y * 0.83 + 1.7);
          float n3 = sin(p.x * 0.21 + p.y * 0.64 - uTime * 0.22);
          float n4 = sin(p.x * 4.6 + p.y * 1.9 + uTime * 0.9);
          vec3 N = normalize(vec3(0.050 * n1 + 0.032 * n2 + 0.045 * n3 + 0.016 * n4, 1.0,
                                  0.050 * n2 - 0.032 * n1 + 0.040 * n3 - 0.018 * n4));
          vec3 V = normalize(uCam - vWorld);
          vec3 S = normalize(uSunDir);
          vec3 R = reflect(-V, N);
          float rs = max(dot(R, S), 0.0);
          float spec = pow(rs, 140.0) * 2.4 + pow(rs, 24.0) * 0.42 + pow(rs, 5.0) * 0.055;
          float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
          float shimmer = 0.72 + 0.28 * n3;
          vec3 warm = vec3(1.0, 0.57, 0.27);
          vec3 col = warm * (spec * (0.35 + 0.82 * vSheen) + 0.052 * vSheen * shimmer);
          col += vec3(0.95, 0.64, 0.42) * fres * 0.15 * vSheen;
          float dist = length(uCam - vWorld);
          float fade = smoothstep(2.5, 10.0, dist) * (1.0 - smoothstep(260.0, 560.0, dist));
          gl_FragColor = vec4(col * fade, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(g, sheenMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'props-sheen';
    group.add(mesh);
  }

  scene.add(group);

  // ============================================================ lens flare rig (4 sprites)
  const flareDefs = [
    { tex: makeFlareGlowTexture(), color: 0xffcf90, opacity: 0.58, scale: [1560, 1560], anc: true },
    { tex: makeFlareStreakTexture(), color: 0xffa24e, opacity: 0.60, scale: [4900, 470], anc: true },
    { tex: makeFlareGlowTexture(), color: 0xfff2d8, opacity: 0.72, scale: [540, 540], anc: true },
    { tex: makeFlareRingTexture(), color: 0xffb070, opacity: 0.14, scale: [4.0, 4.0], anc: true },
  ];
  const sprites = flareDefs.map((d) => {
    const m = new THREE.SpriteMaterial({
      map: d.tex, color: d.color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: d.anc, fog: false,
    });
    const s = new THREE.Sprite(m);
    s.scale.set(d.scale[0], d.scale[1], 1);
    s.visible = false;
    s.frustumCulled = false;
    if (!d.anc) s.renderOrder = 14;
    s.userData.baseOpacity = d.opacity;
    s.userData.anc = d.anc;
    s.userData.baseScale = d.scale;
    scene.add(s);
    return s;
  });

  // ============================================================ runtime state + update
  const _sunW = new THREE.Vector3(), _sunN = new THREE.Vector3(), _camF = new THREE.Vector3();
  const _camR = new THREE.Vector3(), _camU = new THREE.Vector3(), _tmp = new THREE.Vector3(), _ghost = new THREE.Vector3();
  const stats = { flags: flagSpecs.length, drawCallsAdded: 8 + 4 };

  return {
    group, sprites, stats,
    flagMesh,
    update(t, state, cam, dt) {
      if (flagMesh) flagMesh.material.uniforms.uTime.value = t;
      if (sheenMat) { sheenMat.uniforms.uTime.value = t; sheenMat.uniforms.uCam.value.copy(cam.position); }

      // ---- start lights: ready (dim red standby) -> racing follows the HUD start-light timetable (state.time):
      // 0-0.4s off, 0.4-1.2s red, 1.2-1.8s green (fading 1.5-1.8 together with the HUD lamps), off after 1.8s
      const ph = state.phase;
      const st = state.time || 0;
      let lr = 0.10, lg = 0.02, lb = 0.015;
      if (ph === 'racing') {
        if (st >= 0.4 && st < 1.2) { lr = 8.6; lg = 0.55; lb = 0.22; }
        else if (st >= 1.2 && st < 1.8) {
          const k = st < 1.5 ? 1 : Math.max(0, (1.8 - st) / 0.3);
          lr = 0.42 * k; lg = 8.2 * k; lb = 2.1 * k;
        }
      } else if (ph === 'ready') {
        lr = 1.25; lg = 0.16; lb = 0.09;
      }
      lensMat.color.setRGB(lr, lg, lb);

      // ---- sun lens flare
      cam.updateMatrixWorld();
      cam.getWorldDirection(_camF);
      _camR.set(1, 0, 0).applyQuaternion(cam.quaternion);
      _camU.set(0, 1, 0).applyQuaternion(cam.quaternion);
      _sunW.copy(sunDir).multiplyScalar(4500).add(cam.position);
      _sunN.copy(_sunW).project(cam);
      const inFront = _camF.dot(sunDir) > 0.02;   // sun in front of the camera (z_ndc alone is fooled behind it)
      const ax = Math.max(Math.abs(_sunN.x), Math.abs(_sunN.y));
      let vis = inFront ? clamp(1 - smoothstep(0.70, 1.24, ax), 0, 1) : 0;
      if (vis > 0.002) {
        // cheap occlusion probe against the hillside along the sun ray
        for (let d = 26; d <= 560; d += 26) {
          _tmp.copy(sunDir).multiplyScalar(d).add(cam.position);
          if (_tmp.z > 110 || _tmp.z < -5300) continue;
          if (_tmp.y < terrainAt(_tmp.x, _tmp.z) + 2.0) { vis = 0; break; }
        }
      }
      const tanH = Math.tan(cam.fov * 0.5 * Math.PI / 180);
      const aspect = cam.aspect || 16 / 9;
      for (let i = 0; i < sprites.length; i++) {
        const s = sprites[i];
        const on = vis > 0.01;
        s.visible = on;
        if (!on) continue;
        s.material.opacity = s.userData.baseOpacity * vis;
        if (s.userData.anc) {
          s.position.copy(_sunW);
        } else {
          // ghost ring mirrored across screen centre
          const gx = -_sunN.x * 0.46, gy = -_sunN.y * 0.46;
          _ghost.copy(cam.position).addScaledVector(_camF, 14)
            .addScaledVector(_camR, gx * tanH * aspect * 14)
            .addScaledVector(_camU, gy * tanH * 14);
          s.position.copy(_ghost);
        }
      }
    },
  };
}
