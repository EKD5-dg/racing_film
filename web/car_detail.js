// Detailed procedural mid-engine hypercar (Jesko-inspired wide-body), built as merged material buckets.
// Local frame: nose at -Z, tail at +Z, +Y up, wheels at y=0.42. Dynamic parts (wheels / jets / lights)
// stay separate meshes so game.js can animate them; every static part is merged per material.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ============================================================ procedural textures (shared, built once)
let _TEX = null;
function textures() {
  if (_TEX) return _TEX;

  // --- 2x2 twill carbon fibre weave
  const carbon = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d');
    const img = g.createImageData(256, 256), d = img.data;
    let seed = 1337;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const tx = (x / 16) | 0, ty = (y / 16) | 0;
        const over = ((tx + ty) % 4) < 2;
        const fx = (x % 16) / 16, fy = (y % 16) / 16;
        let b;
        if (over) { // warp tow: horizontal fibres, rounded across y
          const prof = Math.sin(Math.PI * fy);
          const streak = 0.86 + 0.14 * Math.sin(x * 1.9 + ty * 3.1);
          b = 21 + 19 * prof * streak;
        } else {    // weft tow: vertical fibres, darker
          const prof = Math.sin(Math.PI * fx);
          const streak = 0.86 + 0.14 * Math.sin(y * 1.9 + tx * 3.1);
          b = 10 + 12 * prof * streak;
        }
        const i = (y * 256 + x) * 4;
        const n = (rnd() - 0.5) * 5;
        d[i] = clamp(b * 0.96 + n, 0, 255); d[i + 1] = clamp(b + n, 0, 255); d[i + 2] = clamp(b * 1.1 + n, 0, 255); d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  })();

  // --- honeycomb intake mesh (tileable: 4 hex columns x 5 rows per tile)
  const hex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#07090b'; g.fillRect(0, 0, 128, 128);
    const R = 128 / (4 * Math.sqrt(3));   // horizontal cell spacing = sqrt3*R = 32
    const sx = Math.sqrt(3) * R, sy = 128 / 5; // row step (25.6, ~squashed 1.5R)
    const ys = sy / (1.5 * R);
    g.strokeStyle = '#48505a'; g.lineWidth = 2.1;
    for (let row = -1; row <= 6; row++) {
      for (let col = -1; col <= 5; col++) {
        const cx = col * sx + ((row & 1) ? sx / 2 : 0), cy = row * sy;
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = Math.PI / 6 + k * Math.PI / 3;
          const px = cx + R * Math.cos(a), py = cy + R * Math.sin(a) * ys;
          if (k === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.closePath(); g.stroke();
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  })();

  // --- license plate
  const plate = (() => {
    const c = document.createElement('canvas'); c.width = 180; c.height = 52;
    const g = c.getContext('2d');
    g.fillStyle = '#dedacd'; g.fillRect(0, 0, 180, 52);
    g.strokeStyle = '#20242a'; g.lineWidth = 4; g.strokeRect(3, 3, 174, 46);
    g.fillStyle = '#16191e'; g.font = 'bold 22px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('COAST 05', 90, 28);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  })();

  _TEX = { carbon, hex, plate };
  return _TEX;
}

// ============================================================ shared materials (built once, reused by all cars)
let _SHARED = null;
function sharedMats() {
  if (_SHARED) return _SHARED;
  const T = textures();
  _SHARED = {
    // NOTE: the game's sunset environment map + directional sun are HDR-hot and ACES/bloom clip easy,
    // so car materials use satin clearcoat (rough .42+), moderate envMapIntensity and no mirror-smooth
    // coat layers; otherwise upper panels / fenders blow out into flat white patches in chase view.
    carbon: new THREE.MeshPhysicalMaterial({
      map: T.carbon, color: 0xffffff, metalness: 0.25, roughness: 0.55,
      clearcoat: 0.45, clearcoatRoughness: 0.45, envMapIntensity: 0.4,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x0a1018, metalness: 0.5, roughness: 0.16, clearcoat: 0.9,
      clearcoatRoughness: 0.12, envMapIntensity: 0.7,
    }),
    dark: new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.45 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.3 }),
    rimDark: new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.5, metalness: 0.85, envMapIntensity: 0.55, side: THREE.DoubleSide }),
    spoke: new THREE.MeshStandardMaterial({ color: 0x8b9199, roughness: 0.34, metalness: 0.92, envMapIntensity: 0.7 }),
    disc: new THREE.MeshStandardMaterial({ color: 0x5a5e64, roughness: 0.45, metalness: 0.85, envMapIntensity: 0.65 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd2d6da, roughness: 0.22, metalness: 1.0, envMapIntensity: 0.85, side: THREE.DoubleSide }),
    accent: new THREE.MeshPhysicalMaterial({
      color: 0xb41212, roughness: 0.45, metalness: 0.2, clearcoat: 0.45, clearcoatRoughness: 0.42, envMapIntensity: 0.45,
    }),
    hex: new THREE.MeshStandardMaterial({ map: T.hex, color: 0xffffff, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.5 }),
    plate: new THREE.MeshStandardMaterial({ map: T.plate, color: 0xffffff, roughness: 0.65, metalness: 0.05 }),
    stripe: new THREE.MeshPhysicalMaterial({
      color: 0xf3f1e8, roughness: 0.42, metalness: 0.05, clearcoat: 0.5, clearcoatRoughness: 0.4, envMapIntensity: 0.5,
    }),
    head: new THREE.MeshStandardMaterial({ color: 0x5b789e, emissive: 0x9fc4ff, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.6 }),
    drl: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xeef6ff, emissiveIntensity: 2.8, roughness: 0.2 }),
    bezel: new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.42, metalness: 0.85, envMapIntensity: 0.7 }),
    lampRed: new THREE.MeshStandardMaterial({ color: 0x3a0404, emissive: 0xff1206, emissiveIntensity: 0.95, roughness: 0.35, metalness: 0.15 }),
  };
  return _SHARED;
}

// ============================================================ geometry helpers
function prepGeo(geo, uvScale) {
  let g = geo;
  if (!g.index) g = mergeVertices(g, 1e-4);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (uvScale) {
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
  }
  g.morphAttributes = {};
  return g;
}

// place geometry: optional euler rotation (XYZ) then translation
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
function TM(geo, pos, rot) {
  if (rot) { _e.set(rot[0] || 0, rot[1] || 0, rot[2] || 0); _q.setFromEuler(_e); }
  else _q.identity();
  _m4.compose(new THREE.Vector3(pos[0] || 0, pos[1] || 0, pos[2] || 0), _q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(_m4);
  return geo;
}

function polyArea2D(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }
  return a;
}

// extrude a (z, y) polygon along X, centered at x=0
function extrudeZY(pts, depth, bevel = 0) {
  const p2 = pts.map(([z, y]) => [-z, y]);
  if (polyArea2D(p2) < 0) p2.reverse();
  const shape = new THREE.Shape(p2.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 2, curveSegments: 6, steps: 1,
  });
  g.rotateY(Math.PI / 2);
  g.translate(-depth / 2, 0, 0);
  return g;
}

// extrude an (x, z) polygon along +Y; bottom at y=0
function extrudeXZ(pts, thick, bevel = 0) {
  const p2 = pts.map(([x, z]) => [x, -z]);
  if (polyArea2D(p2) < 0) p2.reverse();
  const shape = new THREE.Shape(p2.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thick, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 2, curveSegments: 6, steps: 1,
  });
  g.rotateX(-Math.PI / 2);
  return g;
}

// extrude an (x, y) polygon along +Z; front face at z=0
function extrudeXY(shape, depth, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 2, curveSegments: 8, steps: 1,
  });
  return g;
}

// ============================================================ hull / canopy parametric models
const HULL_FIELDS = ['yBot', 'wBot', 'xLow', 'yLow', 'xMax', 'ySh', 'xBulge', 'yBulge', 'wTop', 'yEdge', 'xPeak', 'yPeak', 'yCenter'];
// xBulge/yBulge = fender shoulder: at wheel stations it flares outboard above the tyre (wide-body hip),
// at door stations it falls back to the plain shoulder point between xMax and wTop.
const HULL_KEYS = [
  { z: -2.345, yBot: 0.270, wBot: 0.14, xLow: 0.18, yLow: 0.310, xMax: 0.22, ySh: 0.340, wTop: 0.20, yEdge: 0.380, xPeak: 0.14, yPeak: 0.400, yCenter: 0.385 },
  { z: -2.328, yBot: 0.225, wBot: 0.28, xLow: 0.36, yLow: 0.300, xMax: 0.43, ySh: 0.360, wTop: 0.37, yEdge: 0.410, xPeak: 0.28, yPeak: 0.440, yCenter: 0.420 },
  { z: -2.290, yBot: 0.180, wBot: 0.42, xLow: 0.54, yLow: 0.295, xMax: 0.63, ySh: 0.385, wTop: 0.54, yEdge: 0.445, xPeak: 0.40, yPeak: 0.490, yCenter: 0.460 },
  { z: -2.220, yBot: 0.150, wBot: 0.56, xLow: 0.70, yLow: 0.295, xMax: 0.80, ySh: 0.410, wTop: 0.68, yEdge: 0.485, xPeak: 0.50, yPeak: 0.545, yCenter: 0.500 },
  { z: -2.100, yBot: 0.135, wBot: 0.65, xLow: 0.81, yLow: 0.300, xMax: 0.875, ySh: 0.435, wTop: 0.75, yEdge: 0.530, xPeak: 0.565, yPeak: 0.595, yCenter: 0.530 },
  { z: -1.920, yBot: 0.125, wBot: 0.72, xLow: 0.87, yLow: 0.310, xMax: 0.925, ySh: 0.470, wTop: 0.80, yEdge: 0.585, xPeak: 0.64, yPeak: 0.665, yCenter: 0.575 },
  { z: -1.720, yBot: 0.120, wBot: 0.76, xLow: 0.885, yLow: 0.330, xMax: 0.92, ySh: 0.540, xBulge: 0.955, yBulge: 0.745, wTop: 0.865, yEdge: 0.795, xPeak: 0.75, yPeak: 0.865, yCenter: 0.615 },
  { z: -1.580, yBot: 0.115, wBot: 0.78, xLow: 0.875, yLow: 0.360, xMax: 0.895, ySh: 0.600, xBulge: 1.000, yBulge: 0.840, wTop: 0.91, yEdge: 0.868, xPeak: 0.79, yPeak: 0.925, yCenter: 0.640 },
  { z: -1.400, yBot: 0.115, wBot: 0.80, xLow: 0.865, yLow: 0.380, xMax: 0.885, ySh: 0.605, xBulge: 1.005, yBulge: 0.850, wTop: 0.93, yEdge: 0.888, xPeak: 0.80, yPeak: 0.945, yCenter: 0.652 },
  { z: -1.220, yBot: 0.112, wBot: 0.81, xLow: 0.865, yLow: 0.370, xMax: 0.885, ySh: 0.605, xBulge: 1.005, yBulge: 0.850, wTop: 0.93, yEdge: 0.895, xPeak: 0.80, yPeak: 0.950, yCenter: 0.672 },
  { z: -1.060, yBot: 0.110, wBot: 0.82, xLow: 0.905, yLow: 0.355, xMax: 0.935, ySh: 0.615, xBulge: 0.975, yBulge: 0.820, wTop: 0.885, yEdge: 0.860, xPeak: 0.75, yPeak: 0.900, yCenter: 0.705 },
  { z: -0.880, yBot: 0.110, wBot: 0.84, xLow: 0.945, yLow: 0.335, xMax: 0.975, ySh: 0.585, wTop: 0.805, yEdge: 0.802, xPeak: 0.63, yPeak: 0.842, yCenter: 0.752 },
  { z: -0.600, yBot: 0.110, wBot: 0.85, xLow: 0.955, yLow: 0.320, xMax: 0.985, ySh: 0.565, wTop: 0.80, yEdge: 0.782, xPeak: 0.62, yPeak: 0.826, yCenter: 0.775 },
  { z: -0.200, yBot: 0.110, wBot: 0.85, xLow: 0.95, yLow: 0.310, xMax: 0.98, ySh: 0.560, wTop: 0.79, yEdge: 0.778, xPeak: 0.62, yPeak: 0.822, yCenter: 0.782 },
  { z: 0.220, yBot: 0.110, wBot: 0.85, xLow: 0.95, yLow: 0.310, xMax: 0.98, ySh: 0.570, wTop: 0.80, yEdge: 0.800, xPeak: 0.635, yPeak: 0.845, yCenter: 0.800 },
  { z: 0.580, yBot: 0.112, wBot: 0.845, xLow: 0.935, yLow: 0.320, xMax: 0.965, ySh: 0.595, wTop: 0.82, yEdge: 0.835, xPeak: 0.68, yPeak: 0.875, yCenter: 0.822 },
  { z: 0.800, yBot: 0.118, wBot: 0.825, xLow: 0.90, yLow: 0.345, xMax: 0.915, ySh: 0.640, xBulge: 0.975, yBulge: 0.800, wTop: 0.885, yEdge: 0.855, xPeak: 0.76, yPeak: 0.915, yCenter: 0.835 },
  { z: 0.980, yBot: 0.120, wBot: 0.805, xLow: 0.87, yLow: 0.375, xMax: 0.888, ySh: 0.605, xBulge: 1.003, yBulge: 0.848, wTop: 0.92, yEdge: 0.882, xPeak: 0.80, yPeak: 0.945, yCenter: 0.832 },
  { z: 1.220, yBot: 0.122, wBot: 0.80, xLow: 0.865, yLow: 0.380, xMax: 0.885, ySh: 0.605, xBulge: 1.005, yBulge: 0.850, wTop: 0.93, yEdge: 0.888, xPeak: 0.80, yPeak: 0.955, yCenter: 0.826 },
  { z: 1.420, yBot: 0.128, wBot: 0.80, xLow: 0.865, yLow: 0.380, xMax: 0.885, ySh: 0.605, xBulge: 1.005, yBulge: 0.850, wTop: 0.93, yEdge: 0.890, xPeak: 0.80, yPeak: 0.960, yCenter: 0.826 },
  { z: 1.640, yBot: 0.140, wBot: 0.80, xLow: 0.865, yLow: 0.385, xMax: 0.888, ySh: 0.605, xBulge: 1.005, yBulge: 0.850, wTop: 0.93, yEdge: 0.885, xPeak: 0.80, yPeak: 0.955, yCenter: 0.830 },
  { z: 1.840, yBot: 0.160, wBot: 0.80, xLow: 0.875, yLow: 0.390, xMax: 0.90, ySh: 0.610, xBulge: 0.992, yBulge: 0.835, wTop: 0.915, yEdge: 0.868, xPeak: 0.79, yPeak: 0.940, yCenter: 0.838 },
  { z: 2.040, yBot: 0.180, wBot: 0.79, xLow: 0.875, yLow: 0.400, xMax: 0.90, ySh: 0.625, xBulge: 0.962, yBulge: 0.790, wTop: 0.895, yEdge: 0.842, xPeak: 0.77, yPeak: 0.920, yCenter: 0.845 },
  { z: 2.200, yBot: 0.195, wBot: 0.77, xLow: 0.86, yLow: 0.425, xMax: 0.89, ySh: 0.635, xBulge: 0.925, yBulge: 0.730, wTop: 0.875, yEdge: 0.812, xPeak: 0.755, yPeak: 0.895, yCenter: 0.848 },
  { z: 2.275, yBot: 0.215, wBot: 0.72, xLow: 0.835, yLow: 0.455, xMax: 0.868, ySh: 0.615, xBulge: 0.885, yBulge: 0.685, wTop: 0.855, yEdge: 0.785, xPeak: 0.74, yPeak: 0.875, yCenter: 0.842 },
  { z: 2.302, yBot: 0.240, wBot: 0.64, xLow: 0.76, yLow: 0.480, xMax: 0.79, ySh: 0.600, wTop: 0.77, yEdge: 0.750, xPeak: 0.67, yPeak: 0.835, yCenter: 0.815 },
];
for (const k of HULL_KEYS) {
  if (k.xBulge === undefined) { k.xBulge = lerp(k.xMax, k.wTop, 0.48); k.yBulge = lerp(k.ySh, k.yEdge, 0.55); }
}

function fieldCurve(keys, fields) {
  const zs = keys.map(k => k.z), n = keys.length;
  const vals = {}, slopes = {};
  for (const f of fields) {
    const v = keys.map(k => k[f]);
    vals[f] = v;
    const m = new Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) m[i] = (v[1] - v[0]) / (zs[1] - zs[0]);
      else if (i === n - 1) m[i] = (v[n - 1] - v[n - 2]) / (zs[n - 1] - zs[n - 2]);
      else m[i] = (v[i + 1] - v[i - 1]) / (zs[i + 1] - zs[i - 1]);
    }
    slopes[f] = m;
  }
  return function (z) {
    const out = {};
    let i = 0;
    if (z >= zs[n - 1]) i = n - 2;
    else if (z > zs[0]) { while (i < n - 2 && z > zs[i + 1]) i++; }
    const h = zs[i + 1] - zs[i];
    const t = clamp((z - zs[i]) / h, 0, 1);
    const t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    for (const f of fields) out[f] = h00 * vals[f][i] + h10 * h * slopes[f][i] + h01 * vals[f][i + 1] + h11 * h * slopes[f][i + 1];
    return out;
  };
}
const hullEval = fieldCurve(HULL_KEYS, HULL_FIELDS);

function hullHalfAt(z) {
  const s = hullEval(z);
  return [
    [0, s.yBot],
    [0.58 * s.wBot, s.yBot],
    [0.93 * s.wBot, s.yBot + 0.02],
    [s.wBot, s.yBot + 0.075],
    [s.xLow, s.yLow],
    [s.xMax, s.ySh],
    [s.xBulge, s.yBulge],
    [s.wTop, s.yEdge],
    [lerp(s.wTop, s.xPeak, 0.58), lerp(s.yEdge, s.yPeak, 0.78)],
    [s.xPeak, s.yPeak],
    [s.xPeak * 0.5, lerp(s.yPeak, s.yCenter, 0.74)],
    [0, s.yCenter],
  ];
}

const CANOPY_FIELDS = ['w', 'yBot', 'yTop'];
const CANOPY_KEYS = [
  { z: -1.035, w: 0.60, yBot: 0.70, yTop: 0.772 },
  { z: -0.960, w: 0.648, yBot: 0.70, yTop: 0.815 },
  { z: -0.840, w: 0.682, yBot: 0.70, yTop: 0.895 },
  { z: -0.660, w: 0.692, yBot: 0.70, yTop: 0.990 },
  { z: -0.440, w: 0.682, yBot: 0.70, yTop: 1.068 },
  { z: -0.180, w: 0.662, yBot: 0.70, yTop: 1.110 },
  { z: 0.080, w: 0.635, yBot: 0.70, yTop: 1.122 },
  { z: 0.320, w: 0.595, yBot: 0.70, yTop: 1.100 },
  { z: 0.540, w: 0.541, yBot: 0.70, yTop: 1.038 },
  { z: 0.740, w: 0.476, yBot: 0.70, yTop: 0.962 },
  { z: 0.920, w: 0.406, yBot: 0.71, yTop: 0.892 },
  { z: 1.070, w: 0.302, yBot: 0.72, yTop: 0.855 },
  { z: 1.150, w: 0.160, yBot: 0.74, yTop: 0.840 },
];
const canopyEval = fieldCurve(CANOPY_KEYS, CANOPY_FIELDS);
function canopyHalfAt(z) {
  const s = canopyEval(z);
  return [
    [0, s.yBot],
    [0.5 * s.w, s.yBot],
    [s.w, s.yBot + 0.03],
    [s.w * 0.995, lerp(s.yBot, s.yTop, 0.42)],
    [s.w * 0.93, s.yTop - 0.155],
    [s.w * 0.74, s.yTop - 0.042],
    [s.w * 0.42, s.yTop - 0.004],
    [0, s.yTop],
  ];
}

// Builds a closed Catmull-Rom ring sampler + exact top-surface height lookup from the sampled ring.
function makeLoftModel(halfFn, per) {
  const cache = new Map();
  function ringAt(z) {
    const key = Math.round(z * 4000);
    let r = cache.get(key);
    if (r) return r;
    const half = halfFn(z);
    const ctrl = half.map(([x, y]) => new THREE.Vector3(x, y, 0));
    for (let i = half.length - 2; i >= 1; i--) ctrl.push(new THREE.Vector3(-half[i][0], half[i][1], 0));
    const n = ctrl.length;
    const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 1.0);
    const ring = [];
    for (let s = 0; s < n; s++) for (let j = 0; j < per; j++) {
      const p = curve.getPoint((s + j / per) / n);
      ring.push([p.x, p.y]);
    }
    cache.set(key, ring);
    return ring;
  }
  const topCenter = (halfFn(0).length - 1) * per;
  function topAt(x, z) {
    const ring = ringAt(z);
    const M = ring.length;
    const ax = Math.abs(x);
    if (ax <= 1e-6) return ring[topCenter][1];
    for (let step = 1; step <= topCenter; step++) {
      const ia = (topCenter - step + M) % M, ib = (topCenter - step + 1 + M) % M;
      const a = ring[ia], b = ring[ib];
      if (a[0] >= ax) {
        const t = (ax - b[0]) / Math.max(1e-6, a[0] - b[0]);
        return lerp(b[1], a[1], t);
      }
    }
    return ring[0][1];
  }
  return { ringAt, topAt, topCenter };
}
const HULL = makeLoftModel(hullHalfAt, 3);    // M = 66
const CANOPY = makeLoftModel(canopyHalfAt, 4); // M = 56

// loft a closed tube along Z between z0..z1 with denser rings near both ends
function loftGeo(model, z0, z1, rings, capFront, capBack) {
  const pos = [], uv = [], idx = [];
  const zs = [], rs = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
    const z = lerp(z0, z1, e * 0.72 + t * 0.28);
    zs.push(z); rs.push(model.ringAt(z));
  }
  const M = rs[0].length;
  for (let i = 0; i < rings; i++) for (let j = 0; j < M; j++) {
    pos.push(rs[i][j][0], rs[i][j][1], zs[i]); uv.push(j / M, zs[i] * 0.25);
  }
  const at = (i, j) => i * M + (j % M);
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < M; j++) {
    const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j), d = at(i + 1, j + 1);
    idx.push(a, b, c, b, d, c);
  }
  if (capFront) {
    let my = 0; for (let j = 0; j < M; j++) my += rs[0][j][1];
    const c0 = pos.length / 3; pos.push(0, my / M, zs[0]); uv.push(0.5, 0);
    for (let j = 0; j < M; j++) idx.push(c0, at(0, j + 1), at(0, j));
  }
  if (capBack) {
    let my = 0; for (let j = 0; j < M; j++) my += rs[rings - 1][j][1];
    const c1 = pos.length / 3; pos.push(0, my / M, zs[rings - 1]); uv.push(0.5, 1);
    for (let j = 0; j < M; j++) idx.push(c1, at(rings - 1, j), at(rings - 1, j + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// conformal patch laid on a loft's top surface: u spans [x0,x1](z), v spans z0..z1
function topPatchGeo(model, z0, z1, xFn, offset, nz, nx, uvK = 0) {
  const pos = [], uv = [], idx = [];
  for (let iv = 0; iv <= nz; iv++) {
    const v = iv / nz, z = lerp(z0, z1, v);
    const [x0, x1] = xFn(z);
    for (let iu = 0; iu <= nx; iu++) {
      const u = iu / nx, x = lerp(x0, x1, u);
      pos.push(x, model.topAt(x, z) + offset, z);
      if (uvK) uv.push(x * uvK, z * uvK); else uv.push(u, v);
    }
  }
  for (let iv = 0; iv < nz; iv++) for (let iu = 0; iu < nx; iu++) {
    const a = iv * (nx + 1) + iu, b = (iv + 1) * (nx + 1) + iu, c = a + 1, d = b + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// side-skin ribbon lying on the hull flank at fixed z (door shut lines, handles)
function sideXAt(z, y) {
  const ring = HULL.ringAt(z);
  const M = ring.length, tc = HULL.topCenter;
  // +x side: j = 0..tc, y monotonic increasing
  for (let j = 1; j <= tc; j++) {
    const a = ring[j], b = ring[j - 1];
    if (a[1] >= y) {
      const t = clamp((y - b[1]) / Math.max(1e-6, a[1] - b[1]), 0, 1);
      return lerp(b[0], a[0], t);
    }
  }
  return ring[tc][0];
}
function sideRibbonGeo(z, y0, y1, widthZ, offset, ny = 8, sx = 1) {
  const pos = [], uv = [], idx = [];
  const hw = widthZ / 2;
  for (let iv = 0; iv <= ny; iv++) {
    const y = lerp(y0, y1, iv / ny);
    for (let iu = 0; iu <= 1; iu++) {
      const zz = z + (iu ? hw : -hw);
      pos.push(sx * (sideXAt(zz, y) + offset), y, zz);
      uv.push(iu, iv / ny);
    }
  }
  for (let iv = 0; iv < ny; iv++) {
    const a = iv * 2, b = (iv + 1) * 2, c = a + 1, d = b + 1;
    // outward normal: (a,b,c) = (+y)×(+z) = +x for right flank
    if (sx > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// conforming side-skin patch on the hull flank: v along z, u across [y0,y1](z)
function sidePatchGeo(sx, z0, z1, yFn, offset, nz, ny) {
  const pos = [], uv = [], idx = [];
  for (let iv = 0; iv <= nz; iv++) {
    const v = iv / nz, z = lerp(z0, z1, v);
    const [y0, y1] = yFn(v);
    for (let iu = 0; iu <= ny; iu++) {
      const y = lerp(y0, y1, iu / ny);
      pos.push(sx * (sideXAt(z, y) + offset), y, z);
      uv.push(iu / ny, v);
    }
  }
  const row = ny + 1;
  for (let iv = 0; iv < nz; iv++) for (let iu = 0; iu < ny; iu++) {
    const a = iv * row + iu, b = (iv + 1) * row + iu, c = a + 1, d = b + 1;
    if (sx > 0) idx.push(a, c, b, c, d, b); else idx.push(a, b, c, c, b, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ============================================================ sculpted wheel-arch flare
function flareGeo(zc, sx) {
  const r0 = 0.448;
  // closed (r, x) profile from the inner opening lip, over the crown, down into the hull fender flank
  const prof = [
    [-0.008, 0.965], [0, 1.005], [0.012, 1.040], [0.028, 1.068], [0.046, 1.060],
    [0.058, 1.030], [0.066, 0.985], [0.070, 0.93], [0.068, 0.86], [0.008, 0.86],
  ];
  const M = prof.length, NS = 30;
  const pos = [], idx = [];
  const phi0 = -0.10 * Math.PI, phi1 = 1.10 * Math.PI;
  for (let s = 0; s <= NS; s++) {
    const phi = phi0 + (phi1 - phi0) * s / NS;
    const c = Math.cos(phi), sn = Math.sin(phi);
    const fn = (phi - Math.PI / 2) / (0.60 * Math.PI);
    const tap = smoothstep(0.56, 1.0, Math.abs(fn));
    const kx = 1 - 0.56 * tap, kr = 1 - 0.50 * tap;
    for (let m = 0; m < M; m++) {
      const x = 0.86 + (prof[m][1] - 0.86) * kx;
      const r = r0 + prof[m][0] * kr;
      pos.push(sx * x, 0.42 + r * sn, zc + r * c);
    }
  }
  const at = (s, m) => s * M + (m % M);
  for (let s = 0; s < NS; s++) for (let m = 0; m < M; m++) {
    const a = at(s, m), b = at(s + 1, m), c = at(s, m + 1), d = at(s + 1, m + 1);
    if (sx > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const addCap = (s) => {
    let cx = 0, cy = 0, cz = 0;
    for (let m = 0; m < M; m++) { const i = at(s, m) * 3; cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2]; }
    const ci = pos.length / 3; pos.push(cx / M, cy / M, cz / M);
    for (let m = 0; m < M; m++) {
      const a = at(s, m), b = at(s, m + 1);
      const useAB = (s === 0) === (sx < 0);
      if (useAB) idx.push(ci, a, b); else idx.push(ci, b, a);
    }
  };
  addCap(0); addCap(NS);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ============================================================ wheel geometry (shared by all four wheels)
let _WHEEL = null;
function taperedPrism(r0, r1, w0, w1, x0, x1, d0, d1) {
  const b0 = [x0 - d0 / 2, r0, -w0 / 2], b1 = [x0 - d0 / 2, r0, w0 / 2], b2 = [x0 + d0 / 2, r0, w0 / 2], b3 = [x0 + d0 / 2, r0, -w0 / 2];
  const t0 = [x1 - d1 / 2, r1, -w1 / 2], t1 = [x1 - d1 / 2, r1, w1 / 2], t2 = [x1 + d1 / 2, r1, w1 / 2], t3 = [x1 + d1 / 2, r1, -w1 / 2];
  const v = [];
  const tri = (a, b, c) => v.push(...a, ...b, ...c);
  tri(b0, b2, b1); tri(b0, b3, b2);          // bottom
  tri(t0, t1, t2); tri(t0, t2, t3);          // top
  tri(b0, t0, t3); tri(b0, t3, b3);          // front (-Z)
  tri(b1, b2, t2); tri(b1, t2, t1);          // back (+Z)
  tri(b0, b1, t1); tri(b0, t1, t0);          // left (-X)
  tri(b3, t3, t2); tri(b3, t2, b2);          // right (+X)
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2));
  g.computeVertexNormals();
  return g;
}
function wheelGeos() {
  if (_WHEEL) return _WHEEL;
  const tire = (w) => {
    const h = w / 2, bead = 0.292, sh = 0.414;
    const pts = [
      [bead, -h + 0.03], [0.335, -h], [0.378, -h + 0.004], [sh, -h + 0.03], [0.418, -h + 0.066], [0.42, 0],
      [0.418, h - 0.066], [sh, h - 0.03], [0.378, h - 0.004], [0.335, h], [bead, h - 0.03],
    ];
    const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 44);
    g.rotateZ(-Math.PI / 2);
    return prepGeo(g, 0);
  };
  const barrel = new THREE.CylinderGeometry(0.294, 0.268, 0.275, 40, 1, true);
  barrel.rotateZ(-Math.PI / 2); barrel.translate(-0.005, 0, 0);
  const rotor = new THREE.CylinderGeometry(0.215, 0.215, 0.024, 32); rotor.rotateZ(-Math.PI / 2); rotor.translate(0.012, 0, 0);
  const hat = new THREE.CylinderGeometry(0.082, 0.094, 0.052, 18); hat.rotateZ(-Math.PI / 2); hat.translate(0.03, 0, 0);
  const disc = mergeGeometries([prepGeo(rotor), prepGeo(hat)], false);

  const spokes = [];
  for (let i = 0; i < 10; i++) {
    const pair = i >> 1, k = pair * (Math.PI * 2 / 5) + (i % 2 ? 0.085 : -0.085);
    const g = taperedPrism(0.062, 0.292, 0.042, 0.024, 0.082, 0.130, 0.042, 0.026);
    g.rotateX(k);
    spokes.push(prepGeo(g));
  }
  const lip = new THREE.TorusGeometry(0.288, 0.013, 8, 40); lip.rotateY(Math.PI / 2); lip.translate(0.14, 0, 0);
  const hub = new THREE.CylinderGeometry(0.070, 0.082, 0.055, 18); hub.rotateZ(-Math.PI / 2); hub.translate(0.095, 0, 0);
  const cap = new THREE.CylinderGeometry(0.036, 0.036, 0.024, 16); cap.rotateZ(-Math.PI / 2); cap.translate(0.130, 0, 0);
  spokes.push(prepGeo(lip), prepGeo(hub), prepGeo(cap));
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 2 / 5 + 0.3;
    const lug = new THREE.CylinderGeometry(0.0105, 0.0105, 0.03, 8); lug.rotateZ(-Math.PI / 2); lug.translate(0.112, 0.052 * Math.cos(a), 0.052 * Math.sin(a));
    spokes.push(prepGeo(lug));
  }
  const spoke = mergeGeometries(spokes, false);
  _WHEEL = { tireFront: tire(0.29), tireRear: tire(0.33), barrel: prepGeo(barrel), disc, spoke };
  return _WHEEL;
}

// ============================================================ static body geometry (cached per option flags)
const GEO_CACHE = new Map();
function buildGeometrySet(flagsIn) {
  const flags = Object.assign({ wing: 'swan', roof: 'none', tail: 'quad', exhaust: 'twin', canards: false }, flagsIn);
  const B = new Map();
  const add = (key, geo, uvScale = 0) => {
    if (!geo) return;
    const g = prepGeo(geo, uvScale);
    let arr = B.get(key);
    if (!arr) { arr = []; B.set(key, arr); }
    arr.push(g);
  };
  const UV = 8; // carbon weave tiles per metre

  // ---------------------------------------------------------------- hull + canopy
  add('paint', loftGeo(HULL, -2.345, 2.302, 64, true, true));
  add('glass', loftGeo(CANOPY, -1.035, 1.15, 36, true, true));

  // ---------------------------------------------------------------- roof options: air scoop / shark fin
  if (flags.roof === 'scoop') {
    const yb = CANOPY.topAt(0, -0.12);
    const sc = new THREE.BoxGeometry(0.34, 0.090, 0.66);
    TM(sc, [0, yb + 0.040, -0.10], [-0.055, 0, 0]);
    add('carbon', sc, UV);
    const mouth = new THREE.BoxGeometry(0.27, 0.058, 0.03);
    mouth.translate(0, yb + 0.062, 0.225);
    add('dark', mouth);
    const lip = new THREE.BoxGeometry(0.36, 0.016, 0.68);
    TM(lip, [0, yb + 0.085, -0.10], [-0.055, 0, 0]);
    add('paint', lip);
  }
  if (flags.roof === 'fin' || flags.roof === 'scoopfin') {
    const f0 = HULL.topAt(0, 1.02), f1 = HULL.topAt(0, 1.84);
    const finShape = extrudeZY([[1.00, f0 - 0.01], [1.74, f1 + 0.085], [1.80, f1 + 0.095], [1.66, f1 - 0.01]], 0.034, 0.004);
    add('paint', finShape);
  }
  if (flags.roof === 'scoopfin') {
    const yb = CANOPY.topAt(0, -0.12);
    const sc = new THREE.BoxGeometry(0.34, 0.090, 0.66);
    TM(sc, [0, yb + 0.040, -0.10], [-0.055, 0, 0]);
    add('carbon', sc, UV);
    const mouth = new THREE.BoxGeometry(0.27, 0.058, 0.03);
    mouth.translate(0, yb + 0.062, 0.225);
    add('dark', mouth);
  }

  // ---------------------------------------------------------------- sculpted wheel-arch flares + dark wells
  for (const zc of [-1.40, 1.42]) for (const sx of [1, -1]) add('paint', flareGeo(zc, sx));
  for (const zc of [-1.40, 1.42]) for (const sx of [1, -1]) {
    const liner = new THREE.CylinderGeometry(0.447, 0.447, 0.20, 22, 1, true, -0.42, Math.PI + 0.84);
    liner.rotateZ(Math.PI / 2); liner.translate(sx * 0.93, 0.42, zc);
    add('dark', liner);
  }

  // ---------------------------------------------------------------- hood / deck carbon panels
  if (flags.hoodCarbon !== false) {
    add('carbon', topPatchGeo(HULL, -2.17, -1.00, z => {
      const hw = z < -1.85 ? lerp(0.34, 0.46, clamp((z + 2.17) / 0.32, 0, 1)) : 0.50;
      return [-hw, hw];
    }, 0.013, 28, 10, UV));
  }
  {
    const tray = new THREE.BoxGeometry(1.58, 0.022, 3.86);
    tray.translate(0, 0.103, -0.06);
    add('dark', tray);
  }
  add('carbon', topPatchGeo(HULL, 1.10, 2.235, z => {
    const hw = 0.48 + 0.025 * Math.sin(clamp((z - 1.1) / 1.135, 0, 1) * Math.PI) - 0.04 * smoothstep(1.95, 2.235, z);
    return [-hw, hw];
  }, 0.013, 26, 10, UV));
  // engine cover glass + carbon louvers
  add('glass', topPatchGeo(HULL, 1.18, 1.47, () => [-0.232, 0.232], 0.021, 8, 8));
  for (let i = 0; i < 4; i++) {
    const z = 1.245 + i * 0.058;
    const slat = new THREE.BoxGeometry(0.455, 0.011, 0.050);
    TM(slat, [0, HULL.topAt(0, z) + 0.040, z], [-0.42, 0, 0]);
    add('carbon', slat);
  }
  // slim chrome spine on the rear deck
  add('chrome', topPatchGeo(HULL, 1.53, 2.16, () => [-0.014, 0.014], 0.019, 22, 1));

  // hood heat-extractor vents (dark mesh + carbon slats)
  for (const sx of [1, -1]) {
    add('dark', topPatchGeo(HULL, -1.78, -1.60, () => sx > 0 ? [0.22, 0.44] : [-0.44, -0.22], 0.020, 8, 4));
    for (let i = 0; i < 3; i++) {
      const z = -1.745 + i * 0.052;
      const xm = sx * 0.33;
      const slat = new THREE.BoxGeometry(0.215, 0.009, 0.030);
      TM(slat, [xm, HULL.topAt(xm, z) + 0.028, z], [-0.32, 0, sx * -0.10]);
      add('carbon', slat);
    }
  }

  // stripes (AI #0): hood, roof, rear deck
  if (flags.stripes) {
    for (const sx of [-1, 1]) {
      const cx = sx * 0.19, hw = 0.072;
      add('stripe', topPatchGeo(HULL, -2.10, -1.03, () => [cx - hw, cx + hw], 0.019, 18, 2));
      add('stripe', topPatchGeo(CANOPY, -0.90, 0.80, () => [cx - 0.068, cx + 0.068], 0.009, 24, 2));
      add('stripe', topPatchGeo(HULL, 1.50, 2.12, () => [cx - hw, cx + hw], 0.021, 12, 2));
    }
  }

  // ---------------------------------------------------------------- front fascia
  // front splitter + chin + end fences
  {
    const pts = [
      [-0.58, -2.415], [0.58, -2.415], [0.84, -2.335], [0.95, -2.12], [0.95, -1.93], [0.80, -1.90], [0.50, -1.995],
      [-0.50, -1.995], [-0.80, -1.90], [-0.95, -1.93], [-0.95, -2.12], [-0.84, -2.335],
    ];
    const g = extrudeXZ(pts, 0.03, 0.008); g.translate(0, 0.088, 0);
    add('carbon', g, UV);
    const chin = new THREE.BoxGeometry(0.90, 0.034, 0.32);
    TM(chin, [0, 0.145, -2.20], [0.10, 0, 0]);
    add('carbon', chin, UV);
    for (const sx of [1, -1]) {
      const fence = extrudeZY([[-2.09, 0.088], [-1.92, 0.088], [-1.92, 0.158], [-2.02, 0.158]], 0.024, 0.004);
      fence.translate(sx * 0.925, 0, 0);
      add('carbon', fence, UV);
    }
  }
  // front lower intake mouth (carbon lip + hex mesh + grille bars)
  {
    const mouth = new THREE.BoxGeometry(0.60, 0.098, 0.085);
    mouth.translate(0, 0.283, -2.335);
    add('carbon', mouth, UV);
    const mesh = new THREE.PlaneGeometry(0.54, 0.070);
    mesh.rotateY(Math.PI); mesh.translate(0, 0.283, -2.380);
    add('hex', mesh, 0); // custom uv below
    // fix hex tiling: scale uv to metre tiles (0.12 m per tile)
    const arr = B.get('hex'); const hg = arr[arr.length - 1]; const uv = hg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (0.54 / 0.12), uv.getY(i) * (0.07 / 0.12));
    for (const [w, h, x, y, z] of [[0.60, 0.014, 0, 0.338, -2.377], [0.60, 0.014, 0, 0.228, -2.377], [0.014, 0.110, -0.10, 0.283, -2.377], [0.014, 0.110, 0.10, 0.283, -2.377]]) {
      const bar = new THREE.BoxGeometry(w, h, 0.018); bar.translate(x, y, z); add('carbon', bar, UV);
    }
  }
  // front corner intakes + dive planes
  for (const sx of [1, -1]) {
    const slot = new THREE.BoxGeometry(0.055, 0.15, 0.21);
    TM(slot, [sx * 0.735, 0.345, -2.165], [0, sx * 0.55, 0]);
    add('dark', slot);
    const fin = new THREE.BoxGeometry(0.075, 0.018, 0.19);
    TM(fin, [sx * 0.745, 0.345, -2.170], [0, sx * 0.55, 0]);
    add('carbon', fin, UV);
  }
  if (flags.canards) {
    for (const sx of [1, -1]) {
      for (const [cy, cz, cw] of [[0.415, -2.10, 0.24], [0.345, -2.02, 0.20]]) {
        const cd = new THREE.BoxGeometry(0.036, 0.014, cw);
        TM(cd, [sx * 0.885, cy, cz], [0.22, sx * 0.30, sx * 0.22]);
        add('carbon', cd, UV);
      }
    }
  }
  // headlights: swept blade patches conforming to the fender tops
  for (const sx of [1, -1]) {
    const hwAt = v => 0.060 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(v, 0, 1), 0.60)), 0.85);
    const blade = (grow, offset, v0, v1) => topPatchGeo(HULL, lerp(-2.17, -1.91, v0), lerp(-2.17, -1.91, v1), z => {
      const v = clamp((z + 2.17) / 0.26, 0, 1);
      const cx = sx * (0.455 + 0.245 * v);
      const hw = hwAt(v) + grow;
      return [cx - hw, cx + hw];
    }, offset, 18, 4);
    add('dark', blade(0.016, 0.010, 0.06, 0.94));
    add('head', blade(0, 0.016, 0.12, 0.88));
    // bright DRL strip hugging the inner edge of the lens
    add('drl', topPatchGeo(HULL, -2.145, -1.955, z => {
      const v = clamp((z + 2.17) / 0.26, 0, 1);
      const cx = sx * (0.455 + 0.245 * v);
      const xe = cx - sx * (hwAt(v) - 0.012);
      return [xe - 0.007, xe + 0.007];
    }, 0.020, 14, 1));
  }

  // ---------------------------------------------------------------- side details
  for (const sx of [1, -1]) {
    // side skirt + end winglet
    const skirt = extrudeZY([[-1.00, 0.105], [1.00, 0.105], [1.00, 0.165], [0.86, 0.196], [-0.86, 0.196], [-1.00, 0.165]], 0.12, 0.012);
    skirt.translate(sx * 0.945, 0, 0);
    add('carbon', skirt, UV);
    const winglet = extrudeZY([[0.955, 0.10], [1.035, 0.10], [1.035, 0.225], [0.995, 0.25], [0.955, 0.165]], 0.032, 0.004);
    winglet.translate(sx * 0.985, 0, 0);
    add('carbon', winglet, UV);
    // rear-quarter side intake: conforming dark scoop + carbon lip + inner splitter blade
    const scH = v => 0.020 + 0.098 * Math.pow(clamp(v, 0, 1), 0.55);
    const scY = v => 0.492 + 0.028 * v;
    add('dark', sidePatchGeo(sx, 0.58, 0.955, v => [scY(v) - scH(v), scY(v) + scH(v)], 0.005, 16, 6));
    add('carbon', sidePatchGeo(sx, 0.575, 0.955, v => { const yc = scY(v), hh = scH(v); return [yc + hh - 0.014, yc + hh + 0.020]; }, 0.011, 16, 1), UV);
    add('carbon', sidePatchGeo(sx, 0.67, 0.955, () => [0.452, 0.472], 0.015, 10, 1), UV);
    // door shut lines + handle
    add('dark', sideRibbonGeo(-0.86, 0.215, 0.745, 0.011, 0.004, 10, sx));
    add('dark', sideRibbonGeo(0.60, 0.215, 0.735, 0.011, 0.004, 10, sx));
    const hs = sideXAt(0.46, 0.625) + 0.003;
    const handle = new THREE.BoxGeometry(0.014, 0.024, 0.13); handle.translate(sx * hs, 0.625, 0.46);
    add('dark', handle);
    const insert = new THREE.BoxGeometry(0.016, 0.010, 0.105); insert.translate(sx * (hs + 0.002), 0.625, 0.46);
    add('chrome', insert);
    // mirrors: stalk + painted pod + glass face
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.805, 0.745, -0.71), new THREE.Vector3(sx * 0.905, 0.808, -0.745), new THREE.Vector3(sx * 0.985, 0.845, -0.785),
    ]);
    const stalk = new THREE.TubeGeometry(curve, 8, 0.022, 8, false);
    add('carbon', stalk, UV);
    const pod = new THREE.SphereGeometry(1, 20, 14); pod.scale(0.076, 0.042, 0.100); pod.translate(sx * 1.022, 0.862, -0.80);
    add('paint', pod);
    const mglass = new THREE.SphereGeometry(1, 14, 10); mglass.scale(0.058, 0.031, 0.022); mglass.translate(sx * 1.022, 0.862, -0.706);
    add('glass', mglass);
  }

  // ---------------------------------------------------------------- rear fascia
  const RZ = 2.316; // back face of the carbon rear shield
  {
    const s = new THREE.Shape();
    s.moveTo(-0.72, 0.812);
    s.quadraticCurveTo(-0.822, 0.80, -0.834, 0.63);
    s.quadraticCurveTo(-0.834, 0.44, -0.72, 0.30);
    s.quadraticCurveTo(-0.56, 0.262, 0, 0.262);
    s.quadraticCurveTo(0.56, 0.262, 0.72, 0.30);
    s.quadraticCurveTo(0.834, 0.44, 0.834, 0.63);
    s.quadraticCurveTo(0.822, 0.80, 0.72, 0.812);
    s.quadraticCurveTo(0, 0.832, -0.72, 0.812);
    const plate = extrudeXY(s, 0.05, 0.014);
    plate.translate(0, 0, 2.252); // spans z 2.238..2.316
    add('carbon', plate, UV);
    // valance / lower filler behind exhausts
    const val = new THREE.BoxGeometry(1.46, 0.125, 0.08); val.translate(0, 0.262, 2.305);
    add('carbon', val, UV);
  }
  // light bar recess + bar
  {
    const recess = new THREE.BoxGeometry(1.56, 0.046, 0.012); recess.translate(0, 0.752, RZ + 0.002); add('dark', recess);
    const bar = new THREE.BoxGeometry(1.44, 0.022, 0.014); bar.translate(0, 0.752, RZ + 0.010); add('lampRed', bar);
    const trim = new THREE.BoxGeometry(1.50, 0.007, 0.010); trim.translate(0, 0.708, RZ + 0.001); add('chrome', trim);
  }
  if (flags.tail === 'quad') {
  // quad round tail lamps (dark chrome bezel + emissive dish + hot core)
  for (const sx of [-0.715, -0.565, 0.565, 0.715]) {
    const bez = new THREE.TorusGeometry(0.060, 0.011, 10, 26); bez.translate(sx, 0.662, RZ + 0.007);
    add('bezel', bez);
    const ring = new THREE.RingGeometry(0.031, 0.0535, 28); ring.translate(sx, 0.662, RZ + 0.014);
    add('lampRed', ring);
    const dish = new THREE.CircleGeometry(0.033, 22); dish.translate(sx, 0.662, RZ + 0.012);
    add('lamp', dish);
    const core = new THREE.CircleGeometry(0.012, 14); core.translate(sx, 0.662, RZ + 0.020);
    add('lampCore', core);
  }
  // C-shaped outer hooks framing the lamps
  for (const sx of [-1, 1]) {
    const v = new THREE.BoxGeometry(0.020, 0.167, 0.013); v.translate(sx * 0.797, 0.6685, RZ + 0.008); add('lampRed', v);
    const h = new THREE.BoxGeometry(0.132, 0.020, 0.013); h.translate(sx * 0.731, 0.585, RZ + 0.008); add('lampRed', h);
  }
  } else if (flags.tail === 'bar') {
    // full-width LED light blade + vertical corner signatures
    const strip = new THREE.BoxGeometry(1.56, 0.032, 0.014); strip.translate(0, 0.662, RZ + 0.011); add('lampRed', strip);
    const core = new THREE.BoxGeometry(1.46, 0.012, 0.008); core.translate(0, 0.662, RZ + 0.020); add('lampCore', core);
    for (const sx of [-1, 1]) {
      const v = new THREE.BoxGeometry(0.032, 0.155, 0.014); v.translate(sx * 0.775, 0.690, RZ + 0.009); add('lampRed', v);
      const vt = new THREE.BoxGeometry(0.014, 0.105, 0.008); vt.translate(sx * 0.775, 0.690, RZ + 0.018); add('lampCore', vt);
    }
  } else {
    // twin horizontal lamp blocks
    for (const sx of [-1, 1]) {
      const hb = new THREE.BoxGeometry(0.46, 0.120, 0.014); hb.translate(sx * 0.47, 0.662, RZ + 0.007); add('dark', hb);
      const hr = new THREE.BoxGeometry(0.42, 0.082, 0.014); hr.translate(sx * 0.47, 0.662, RZ + 0.012); add('lampRed', hr);
      const hc = new THREE.BoxGeometry(0.34, 0.034, 0.010); hc.translate(sx * 0.47, 0.662, RZ + 0.021); add('lampCore', hc);
    }
  }
  // V / Y emblem (satin chrome)
  {
    for (const sx of [-1, 1]) {
      const arm = new THREE.BoxGeometry(0.022, 0.132, 0.016);
      TM(arm, [sx * 0.043, 0.607, RZ + 0.012], [0, 0, sx * -0.56]);
      add('chrome', arm);
    }
    const stem = new THREE.BoxGeometry(0.020, 0.050, 0.016); stem.translate(0, 0.540, RZ + 0.012); add('chrome', stem);
  }
  // rear mesh grilles (hex panels + glossy black frames)
  for (const sx of [-1, 1]) {
    const gx = sx * 0.375, gy = 0.495;
    const mesh = new THREE.PlaneGeometry(0.30, 0.125); mesh.translate(gx, gy, RZ + 0.004);
    add('hex', mesh);
    const arr = B.get('hex'); const hg = arr[arr.length - 1]; const uv = hg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (0.30 / 0.12), uv.getY(i) * (0.125 / 0.12));
    for (const [w, h, x, y] of [[0.326, 0.015, gx, gy + 0.070], [0.326, 0.015, gx, gy - 0.070], [0.015, 0.155, gx - 0.156, gy], [0.015, 0.155, gx + 0.156, gy]]) {
      const fr = new THREE.BoxGeometry(w, h, 0.022); fr.translate(x, y, RZ + 0.006); add('dark', fr);
    }
  }
  // license plate + frame
  {
    const frame = new THREE.BoxGeometry(0.292, 0.090, 0.012); frame.translate(0, 0.475, RZ + 0.002); add('dark', frame);
    const pl = new THREE.PlaneGeometry(0.27, 0.075); pl.translate(0, 0.475, RZ + 0.010);
    add('plate', pl);
  }
  // reverse lamps (mesh only when opts.reverseLights)
  if (flags.reverseLights) {
    for (const sx of [-1, 1]) {
      const hs = new THREE.BoxGeometry(0.125, 0.040, 0.010); hs.translate(sx * 0.375, 0.400, RZ + 0.002); add('dark', hs);
      const rl = new THREE.BoxGeometry(0.105, 0.026, 0.014); rl.translate(sx * 0.375, 0.400, RZ + 0.008); add('reverse', rl);
    }
  }
  // twin exhausts: rolled chrome tips + dark inner bores
  {
    const prof = [
      [0.056, -0.10], [0.056, 0.055], [0.065, 0.082], [0.080, 0.092], [0.090, 0.078], [0.090, 0.050],
      [0.082, 0.005], [0.082, -0.10], [0.056, -0.10],
    ];
    const exX = flags.exhaust === 'quad' ? [-0.60, -0.46, 0.46, 0.60] : flags.exhaust === 'single' ? [0] : [-0.16, 0.16];
    const exK = flags.exhaust === 'quad' ? 0.80 : flags.exhaust === 'single' ? 1.30 : 1.0;
    for (const sx of exX) {
      const tip = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r * exK, h)), 28);
      tip.rotateX(Math.PI / 2); tip.translate(sx, 0.332, 2.305);
      add('chrome', tip);
      const bore = new THREE.CircleGeometry(0.060 * exK, 20); bore.translate(sx, 0.332, 2.302);
      add('dark', bore);
    }
  }
  // diffuser ramp + vertical strakes + outer fences
  {
    const ramp = extrudeZY([[1.90, 0.095], [2.38, 0.225], [2.38, 0.255], [1.90, 0.125]], 1.56, 0.006);
    add('carbon', ramp, UV);
    for (const fx of [-0.66, -0.44, -0.22, 0, 0.22, 0.44, 0.66]) {
      const fin = extrudeZY([[2.00, 0.10], [2.385, 0.10], [2.385, 0.262], [2.335, 0.262], [2.00, 0.148]], 0.022, 0);
      fin.translate(fx, 0, 0);
      add('carbon', fin, UV);
    }
    for (const sx of [-1, 1]) {
      const fence = extrudeZY([[2.00, 0.088], [2.40, 0.088], [2.40, 0.36], [2.32, 0.36], [2.00, 0.175]], 0.028, 0.004);
      fence.translate(sx * 0.79, 0, 0);
      add('carbon', fence, UV);
    }
  }

  // ---------------------------------------------------------------- rear aero: per-style wing kit
  if (flags.wing === 'swan') {
    // swan-neck hypercar wing (hero default)
    const af = [
      [1.90, 1.185], [1.96, 1.214], [2.06, 1.244], [2.18, 1.272], [2.30, 1.294],
      [2.30, 1.282], [2.18, 1.253], [2.05, 1.223], [1.95, 1.199],
    ];
    const wing = extrudeZY(af, 2.08, 0.013);
    add('carbon', wing, UV);
    const gurney = new THREE.BoxGeometry(2.05, 0.036, 0.014); gurney.translate(0, 1.306, 2.303); add('carbon', gurney, UV);
    const epPts = [[1.845, 1.12], [1.87, 1.085], [2.31, 1.18], [2.365, 1.235], [2.365, 1.34], [2.32, 1.375], [1.93, 1.29], [1.845, 1.19]];
    for (const sx of [-1, 1]) {
      const ep = extrudeZY(epPts, 0.024, 0.006);
      ep.translate(sx * 1.045, 0, 0);
      add('carbon', ep, UV);
      const acc = extrudeZY([[2.00, 1.218], [2.30, 1.278], [2.30, 1.326], [2.00, 1.262]], 0.010, 0.002);
      acc.translate(sx * 1.062, 0, 0);
      add('accent', acc);
      // swan-neck bracket arching over the wing top
      const pts = [
        new THREE.Vector3(sx * 0.42, 0.80, 1.56), new THREE.Vector3(sx * 0.42, 0.95, 1.66), new THREE.Vector3(sx * 0.42, 1.12, 1.80),
        new THREE.Vector3(sx * 0.42, 1.25, 1.94), new THREE.Vector3(sx * 0.42, 1.315, 2.06), new THREE.Vector3(sx * 0.42, 1.285, 2.15),
      ];
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.058, 10, false);
      tube.translate(-sx * 0.42, 0, 0); tube.scale(0.52, 1, 1); tube.translate(sx * 0.42, 0, 0);
      add('carbon', tube, UV);
    }
  } else if (flags.wing === 'gt') {
    // tall straight-pylon GT wing on the deck
    const af = [
      [1.88, 1.255], [1.95, 1.288], [2.07, 1.318], [2.20, 1.348], [2.32, 1.368],
      [2.32, 1.354], [2.20, 1.335], [2.05, 1.303], [1.94, 1.272],
    ];
    const wing = extrudeZY(af, 1.76, 0.012);
    add('carbon', wing, UV);
    const gurney = new THREE.BoxGeometry(1.72, 0.038, 0.014); gurney.translate(0, 1.382, 2.318); add('carbon', gurney, UV);
    for (const sx of [-1, 1]) {
      const pylon = extrudeZY([[1.96, 0.82], [2.10, 0.82], [2.16, 1.30], [2.04, 1.30]], 0.062, 0.008);
      pylon.translate(sx * 0.56, 0, 0);
      add('carbon', pylon, UV);
      const ep = extrudeZY([[1.85, 1.19], [2.36, 1.27], [2.375, 1.42], [2.20, 1.445], [1.90, 1.40], [1.85, 1.28]], 0.030, 0.006);
      ep.translate(sx * 0.895, 0, 0);
      add('carbon', ep, UV);
      const acc = extrudeZY([[1.98, 1.30], [2.30, 1.345], [2.30, 1.39], [1.98, 1.345]], 0.010, 0.002);
      acc.translate(sx * 0.912, 0, 0);
      add('accent', acc);
    }
  } else if (flags.wing === 'double') {
    // twin-element wing on swept pylons
    for (const [y0, z0, span] of [[1.20, 0.0, 2.02], [1.335, 0.10, 1.86]]) {
      const af = [
        [1.88 + z0, y0 - 0.005], [1.95 + z0, y0 + 0.022], [2.08 + z0, y0 + 0.048], [2.22 + z0, y0 + 0.072], [2.33 + z0, y0 + 0.088],
        [2.33 + z0, y0 + 0.074], [2.22 + z0, y0 + 0.056], [2.06 + z0, y0 + 0.032], [1.94 + z0, y0 + 0.010],
      ];
      add('carbon', extrudeZY(af, span, 0.012), UV);
      const gurney = new THREE.BoxGeometry(span - 0.04, 0.030, 0.013); gurney.translate(0, y0 + 0.094, 2.325 + z0); add('carbon', gurney, UV);
    }
    for (const sx of [-1, 1]) {
      const pylon = extrudeZY([[1.96, 0.82], [2.12, 0.82], [2.20, 1.36], [2.06, 1.36]], 0.056, 0.008);
      pylon.translate(sx * 0.58, 0, 0);
      add('carbon', pylon, UV);
      const ep = extrudeZY([[1.85, 1.15], [2.37, 1.24], [2.40, 1.46], [2.24, 1.47], [1.90, 1.36], [1.85, 1.25]], 0.028, 0.006);
      ep.translate(sx * 1.025, 0, 0);
      add('carbon', ep, UV);
      const acc = extrudeZY([[2.02, 1.24], [2.32, 1.29], [2.32, 1.34], [2.02, 1.29]], 0.010, 0.002);
      acc.translate(sx * 1.042, 0, 0);
      add('accent', acc);
    }
  } else if (flags.wing === 'duck') {
    // ducktail lip spoiler integrated into the rear deck
    const lip = extrudeZY([[2.03, 0.835], [2.22, 0.862], [2.355, 0.930], [2.368, 0.975], [2.31, 0.970], [2.16, 0.905], [2.03, 0.865]], 1.50, 0.012);
    add('carbon', lip, UV);
    for (const sx of [-1, 1]) {
      const finlet = extrudeZY([[2.04, 0.84], [2.36, 0.925], [2.372, 0.995], [2.30, 0.985], [2.04, 0.878]], 0.032, 0.004);
      finlet.translate(sx * 0.765, 0, 0);
      add('carbon', finlet, UV);
      const acc = extrudeZY([[2.12, 0.905], [2.34, 0.95], [2.34, 0.972], [2.12, 0.932]], 0.010, 0.002);
      acc.translate(sx * 0.782, 0, 0);
      add('accent', acc);
    }
  } else {
    // 'none': clean deck with a slim carbon lip
    const lip = extrudeZY([[2.16, 0.838], [2.34, 0.862], [2.352, 0.892], [2.31, 0.892], [2.16, 0.862]], 1.28, 0.008);
    add('carbon', lip, UV);
  }

  // ---------------------------------------------------------------- brake calipers (static, chunky red arcs)
  for (const zc of [-1.40, 1.42]) for (const sx of [-1, 1]) {
    const cal = new THREE.TorusGeometry(0.228, 0.036, 8, 14, 1.0);
    cal.rotateY(Math.PI / 2); cal.rotateX(-1.55);
    cal.scale(1.65, 1, 1);
    cal.translate(sx * 0.92, 0.42, zc);
    add('accent', cal);
  }

  // ---------------------------------------------------------------- merge buckets
  const merged = new Map();
  for (const [key, list] of B) merged.set(key, list.length === 1 ? list[0] : mergeGeometries(list, false));
  return merged;
}

function getGeomSet(opts) {
  const flags = {
    hoodCarbon: opts.hoodCarbon !== false,
    stripes: !!opts.stripes,
    reverseLights: !!opts.reverseLights,
    wing: opts.wing || 'swan',
    roof: opts.roof || 'none',
    tail: opts.tail || 'quad',
    exhaust: opts.exhaust || 'twin',
    canards: !!opts.canards,
  };
  const key = `${flags.hoodCarbon ? 1 : 0}|${flags.stripes ? 1 : 0}|${flags.reverseLights ? 1 : 0}|${flags.wing}|${flags.roof}|${flags.tail}|${flags.exhaust}|${flags.canards ? 1 : 0}`;
  let set = GEO_CACHE.get(key);
  if (!set) { set = buildGeometrySet(flags); GEO_CACHE.set(key, set); }
  return set;
}

// ============================================================ public builder
export function buildDetailedCar(colorHex, opts = {}) {
  const g = new THREE.Group();
  const S = sharedMats();
  const WG = wheelGeos();

  // glossy two-layer paint: metallic base + a tight clearcoat so the sunset env map reads as real reflections
  const paint = new THREE.MeshPhysicalMaterial({
    color: colorHex, metalness: 0.55, roughness: 0.32, clearcoat: 1.0,
    clearcoatRoughness: 0.09, envMapIntensity: 0.72, specularIntensity: 0.85,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: opts.coolTail ? 0x001020 : 0x420303, emissive: 0xff0e05, emissiveIntensity: 5.6, roughness: 0.32,
  });
  const lampCore = new THREE.MeshBasicMaterial({ color: opts.coolTail ? 0xffd0b0 : 0xffb090 });
  if (!opts.coolTail) lampCore.color.setRGB(1.25, 0.46, 0.26);
  else lampCore.color.setRGB(1.1, 0.72, 0.52);
  let reverseMat = null;
  if (opts.reverseLights) {
    reverseMat = new THREE.MeshStandardMaterial({ color: 0x33363a, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.4 });
  }
  const mats = {
    paint, lamp: lampMat, lampCore, reverse: reverseMat, ...S,
  };
  if (opts.accentColor !== undefined) {
    const am = S.accent.clone(); am.color.setHex(opts.accentColor); mats.accent = am;
  }
  if (opts.rimColor !== undefined) {
    const rm = S.spoke.clone(); rm.color.setHex(opts.rimColor); mats.spoke = rm;
  }

  // ---------------------------------------------------------------- static merged panels
  const set = getGeomSet(opts);
  let accentMesh = null;
  for (const [key, geo] of set) {
    const mat = mats[key];
    if (!mat) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    g.add(mesh);
  }
  g.traverse((o) => { if (o.isMesh && o.material === mats.accent) accentMesh = o; });

  // ---------------------------------------------------------------- wheels (steer -> spin -> tire/rim/disc/spokes)
  const wheels = [];
  for (const [sz, front] of [[-1.40, true], [1.42, false]]) {
    for (const sx of [-1, 1]) {
      const steer = new THREE.Group();
      steer.position.set(sx * 0.88, 0.42, sz);
      g.add(steer);
      const spin = new THREE.Group();
      if (sx < 0) spin.rotation.y = Math.PI; // mirror rim dish to the outboard side on the left
      steer.add(spin);
      const t = new THREE.Mesh(front ? WG.tireFront : WG.tireRear, S.rubber); spin.add(t);
      const r = new THREE.Mesh(WG.barrel, S.rimDark); spin.add(r);
      const d = new THREE.Mesh(WG.disc, S.disc); spin.add(d);
      const sp = new THREE.Mesh(WG.spoke, mats.spoke); spin.add(sp);
      wheels.push({ steer, spin, tire: t, rim: r, disc: d, caliper: accentMesh, front, side: sx < 0 ? -1 : 1 });
    }
  }
  g.userData.wheels = wheels;
  g.userData.tailMat = lampMat;
  g.userData.tailCore = lampCore;
  g.userData.coolTail = !!opts.coolTail;

  // ---------------------------------------------------------------- exhaust flames (additive sprites, animated by game.js)
  const jets = [];
  if (opts.jetTex) {
    for (const sx of [-0.16, 0.16]) {
      const outer = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.46), new THREE.MeshBasicMaterial({
        map: opts.jetTex, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xff9a4a,
      }));
      outer.position.set(sx, 0.318, 2.438); outer.rotation.z = (sx < 0 ? 1 : -1) * 0.08; outer.scale.set(0.92, 0.85, 1);
      g.add(outer);
      const core = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.26), new THREE.MeshBasicMaterial({
        map: opts.jetTex, transparent: true, opacity: 1.0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xfff4e6,
      }));
      core.position.set(sx, 0.325, 2.458); core.scale.set(0.88, 0.72, 1);
      g.add(core);
      jets.push({ outer, core });
    }
  }
  g.userData.jets = jets;

  // ---------------------------------------------------------------- shadow / glow / lights
  if (opts.shadowTex) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 6.2), new THREE.MeshBasicMaterial({
      map: opts.shadowTex, transparent: true, depthWrite: false, opacity: 0.85, color: 0x000000,
    }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(0, 0.015, 0); g.add(sh);
  }
  if (opts.glowTex) {
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 6.6), new THREE.MeshBasicMaterial({
      map: opts.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.34, fog: false,
    }));
    glow.rotation.x = -Math.PI / 2; glow.position.set(0, 0.026, 2.5); g.add(glow);
    g.userData.glowMat = glow.material;
  }
  if (opts.lights) {
    const brakeLights = [];
    for (const sx of [-0.62, 0.62]) {
      const pl = new THREE.PointLight(0xff1a06, 1.1, 5.0, 2);
      pl.position.set(sx, 0.30, 2.75); g.add(pl);
      brakeLights.push(pl);
    }
    g.userData.brakeLights = brakeLights;
  }
  if (reverseMat) g.userData.reverseMat = reverseMat;

  return g;
}
