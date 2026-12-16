// fx.js — pooled procedural particle effects for Coast Run.
// Three fixed-capacity pools (tire smoke 96, sparks/flash 128, nitro trail 96) rendered as camera-facing
// quads with hand-written ShaderMaterials. Textures are generated once with Canvas2D. No per-frame allocations.
import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------------ texture helpers
function texRng(seed) {
  let a = seed | 0;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function thash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function tnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(thash2(xi, yi), thash2(xi + 1, yi), u), lerp(thash2(xi, yi + 1), thash2(xi + 1, yi + 1), u), v);
}
function tfbm(x, y, oct) {
  let v = 0, a = 0.5, fx = x, fy = y;
  for (let i = 0; i < oct; i++) { v += a * tnoise(fx, fy); fx = fx * 2.03 + 11.3; fy = fy * 2.03 + 5.7; a *= 0.5; }
  return v;
}

// soft lobed smoke puff: warm top-lit shading baked into RGB, density in A
function makePuffTexture() {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const d = img.data;
  const lobes = [[0, 0.02, 0.34], [0.17, -0.07, 0.24], [-0.17, -0.03, 0.25], [0.04, 0.16, 0.22], [-0.03, -0.19, 0.20]];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1;
      let dens = 0;
      for (let k = 0; k < lobes.length; k++) {
        const dx = u - lobes[k][0], dy = v - lobes[k][1], r = lobes[k][2];
        const dd = 1 - Math.sqrt(dx * dx + dy * dy) / r;
        if (dd > 0) dens += dd * dd * (3 - 2 * dd) * (k === 0 ? 1.0 : 0.70);
      }
      dens = Math.min(1, dens * 0.88);
      const n = tfbm(u * 2.3 + 3.1, v * 2.3 + 1.7, 4);
      const n2 = tfbm(u * 5.4 + 7.7, v * 5.4 + 2.2, 3);
      let a = dens * (0.55 + 0.62 * n);
      a = clamp(a * 1.32 - 0.07, 0, 1);
      const rr = Math.sqrt(u * u + v * v);
      if (rr > 0.80) a *= Math.max(0, 1 - Math.pow((rr - 0.80) / 0.20, 2));
      a = Math.pow(a, 1.2);
      // top-left lit, belly shaded
      let shade = 0.80 + 0.20 * (-u * 0.42 - v * 0.52) + 0.13 * (n2 - 0.5);
      shade = clamp(shade, 0.56, 1.04);
      const idx = (y * S + x) * 4;
      d[idx] = Math.round(255 * shade);
      d[idx + 1] = Math.round(240 * shade);
      d[idx + 2] = Math.round(226 * shade);
      d[idx + 3] = Math.round(255 * a);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

// compact short spark streak (long axis = local +Y; the pool aligns it with screen-projected velocity)
function makeSparkTexture() {
  const S = 96;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  const cx = S / 2, cy = S / 2;
  const grd = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.17);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,238,196,0.82)');
  grd.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  // thin tapered ember streak (no 4-point star arms)
  for (let y = 6; y < S - 6; y++) {
    const t = (y - 6) / (S - 12);
    const prof = Math.sin(Math.PI * t);
    const w = 0.55 + 2.3 * Math.pow(prof, 2.6);
    const a = 0.92 * Math.pow(prof, 0.8);
    const lg = g.createLinearGradient(cx - w, 0, cx + w, 0);
    lg.addColorStop(0, 'rgba(255,170,70,0)');
    lg.addColorStop(0.5, 'rgba(255,246,222,' + a.toFixed(3) + ')');
    lg.addColorStop(1, 'rgba(255,170,70,0)');
    g.fillStyle = lg;
    g.fillRect(cx - w, y, w * 2, 1.05);
  }
  // tiny horizontal glint at the hot core only
  const hg = g.createLinearGradient(cx - S * 0.11, 0, cx + S * 0.11, 0);
  hg.addColorStop(0, 'rgba(255,170,80,0)'); hg.addColorStop(0.5, 'rgba(255,240,210,0.5)'); hg.addColorStop(1, 'rgba(255,170,80,0)');
  g.fillStyle = hg; g.fillRect(cx - S * 0.11, cy - 0.8, S * 0.22, 1.6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// soft orange-white flash glow
function makeFlashTexture() {
  const S = 128;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.clearRect(0, 0, S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 1, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, 'rgba(255,255,245,1)');
  grd.addColorStop(0.22, 'rgba(255,224,170,0.80)');
  grd.addColorStop(0.52, 'rgba(255,140,62,0.28)');
  grd.addColorStop(1, 'rgba(255,90,30,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// elongated nitro wake streamer: hot compact head near the leading tip (canvas top = local +Y = velocity dir),
// wispy tapered tail trailing behind; narrow across the short axis. No radial spokes / starburst.
function makeWakeTexture() {
  const W = 64, H = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const cx = W / 2;
  const rnd = texRng(7721);
  const wob = rnd() * 6.28, wob2 = rnd() * 6.28;
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);                                  // 0 = leading tip, 1 = tail end
    const head = Math.exp(-Math.pow((t - 0.17) / 0.15, 2));
    const tail = t > 0.17 ? Math.pow(1 - (t - 0.17) / 0.83, 1.7) * 0.58 : 0;
    const prof = Math.min(1, Math.max(head, tail));
    const a = Math.pow(prof, 0.9) * 0.95;
    if (a < 0.006) continue;
    const halfW = W * (0.055 + 0.21 * Math.pow(prof, 0.85)) * (0.86 + 0.14 * Math.sin(t * 15.0 + wob));
    const off = Math.sin(t * 6.5 + wob2) * W * 0.045 * t;   // gentle wisp sway toward the tail
    const lg = g.createLinearGradient(cx + off - halfW, 0, cx + off + halfW, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(255,255,255,' + a.toFixed(3) + ')');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(cx + off - halfW, y, halfW * 2, 1.05);
  }
  // hot core at the head
  const cy = H * 0.17;
  const grd = g.createRadialGradient(cx, cy, 0, cx, cy, W * 0.24);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.45, 'rgba(235,246,255,0.55)');
  grd.addColorStop(1, 'rgba(190,225,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------------ pool material
function makePoolMaterial(mapA, mapB, additive, sizeMul, aspect, nearA, nearB, farA, farB) {
  const uniforms = {
    uMapA: { value: mapA },
    uMapB: { value: mapB || mapA },
    uSizeMul: { value: sizeMul },
    uAspect: { value: aspect },
    uNear: { value: new THREE.Vector2(nearA, nearB) },
    uFar: { value: new THREE.Vector2(farA, farB) },
  };
  const vertexShader = `
    attribute vec2 aCorner;
    attribute vec2 aSizeRot;
    attribute vec4 aColor;
    attribute float aKind;
    uniform float uSizeMul;
    uniform float uAspect;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vKind;
    varying float vDepth;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float c = cos(aSizeRot.y), s = sin(aSizeRot.y);
      vec2 cc = vec2(aCorner.x, aCorner.y * uAspect);          // long axis = local Y (uAspect = 1 for square quads)
      vec2 cr = vec2(cc.x * c - cc.y * s, cc.x * s + cc.y * c);
      mv.xy += cr * (aSizeRot.x * uSizeMul);
      gl_Position = projectionMatrix * mv;
      vUv = aCorner + 0.5;
      vColor = aColor;
      vKind = aKind;
      vDepth = -mv.z;
    }
  `;
  const common = `
    uniform sampler2D uMapA;
    uniform sampler2D uMapB;
    uniform vec2 uNear;
    uniform vec2 uFar;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vKind;
    varying float vDepth;
  `;
  const fragmentShader = additive ? `
    ${common}
    void main() {
      vec4 tA = texture2D(uMapA, vUv);
      vec4 tB = texture2D(uMapB, vUv);
      vec4 t = mix(tA, tB, clamp(vKind, 0.0, 1.0));
      float fade = smoothstep(uNear.x, uNear.y, vDepth) * (1.0 - smoothstep(uFar.x, uFar.y, vDepth));
      gl_FragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a * fade);
    }
  ` : `
    ${common}
    void main() {
      vec4 t = texture2D(uMapA, vUv);
      float a = t.a * vColor.a * smoothstep(uNear.x, uNear.y, vDepth) * (1.0 - smoothstep(uFar.x, uFar.y, vDepth));
      if (a < 0.004) discard;
      gl_FragColor = vec4(t.rgb * vColor.rgb, a);
    }
  `;
  return new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, depthTest: true,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false, side: THREE.DoubleSide, toneMapped: false,
  });
}

// ------------------------------------------------------------------ fixed-capacity quad particle pool
const CORNERS = [-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5];
const QUAD_INDEX = [0, 1, 2, 2, 1, 3];

class ParticlePool {
  constructor(max, material, alignVel = false) {
    this.max = max;
    this.alignVel = alignVel;      // kind-0 particles are oriented along screen-projected velocity in flush()
    this.cursor = 0;
    this.aliveCount = 0;
    this.px = new Float32Array(max); this.py = new Float32Array(max); this.pz = new Float32Array(max);
    this.vx = new Float32Array(max); this.vy = new Float32Array(max); this.vz = new Float32Array(max);
    this.age = new Float32Array(max); this.life = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.r = new Float32Array(max); this.g = new Float32Array(max); this.b = new Float32Array(max);
    this.rot = new Float32Array(max); this.rotV = new Float32Array(max);
    this.ay = new Float32Array(max); this.drag = new Float32Array(max); this.kind = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    this.gpuPos = new Float32Array(max * 4 * 3);
    this.gpuSizeRot = new Float32Array(max * 4 * 2);
    this.gpuColor = new Float32Array(max * 4 * 4);
    this.gpuKind = new Float32Array(max * 4);
    const corners = new Float32Array(max * 4 * 2);
    const idx = new Uint16Array(max * 6);
    for (let i = 0; i < max; i++) {
      for (let k = 0; k < 4; k++) {
        corners[(i * 4 + k) * 2] = CORNERS[k * 2];
        corners[(i * 4 + k) * 2 + 1] = CORNERS[k * 2 + 1];
      }
      for (let k = 0; k < 6; k++) idx[i * 6 + k] = i * 4 + QUAD_INDEX[k];
    }
    const posAttr = new THREE.BufferAttribute(this.gpuPos, 3); posAttr.setUsage(THREE.DynamicDrawUsage);
    const srAttr = new THREE.BufferAttribute(this.gpuSizeRot, 2); srAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.gpuColor, 4); colAttr.setUsage(THREE.DynamicDrawUsage);
    const kindAttr = new THREE.BufferAttribute(this.gpuKind, 1); kindAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', posAttr);
    g.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
    g.setAttribute('aSizeRot', srAttr);
    g.setAttribute('aColor', colAttr);
    g.setAttribute('aKind', kindAttr);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.geometry = g;
    this.posAttr = posAttr; this.srAttr = srAttr; this.colAttr = colAttr; this.kindAttr = kindAttr;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additiveOrder(material);
    this.mesh.visible = false;
  }

  clear() {
    this.life.fill(0);
    this.age.fill(0);
    this.aliveCount = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  // spawn one particle; returns slot index
  spawn(x, y, z, vx, vy, vz, life, s0, s1, a0, r, g, b, rot, rotV, ay, drag, kind) {
    const i = this.cursor;
    this.cursor = i + 1 >= this.max ? 0 : i + 1;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life;
    this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0;
    this.r[i] = r; this.g[i] = g; this.b[i] = b;
    this.rot[i] = rot; this.rotV[i] = rotV;
    this.ay[i] = ay; this.drag[i] = drag; this.kind[i] = kind;
    return i;
  }

  step(dt) {
    const { px, py, pz, vx, vy, vz, age, life, ay, drag, rot, rotV } = this;
    for (let i = 0; i < this.max; i++) {
      const l = life[i];
      if (l <= 0) continue;
      const a = age[i] + dt;
      if (a >= l) { life[i] = 0; continue; }
      age[i] = a;
      const d = Math.exp(-drag[i] * dt);
      const nvx = vx[i] * d, nvz = vz[i] * d;
      const nvy = vy[i] * d + ay[i] * dt;
      vx[i] = nvx; vy[i] = nvy; vz[i] = nvz;
      px[i] += nvx * dt; py[i] += nvy * dt; pz[i] += nvz * dt;
      rot[i] += rotV[i] * dt;
    }
  }

  // analytically age a single slot (used when a hit burst is detected late)
  advanceOne(i, dt) {
    const n = Math.max(1, Math.ceil(dt / 0.05));
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      const l = this.life[i];
      if (l <= 0) return;
      const a = this.age[i] + h;
      if (a >= l) { this.life[i] = 0; return; }
      this.age[i] = a;
      const d = Math.exp(-this.drag[i] * h);
      this.vx[i] *= d; this.vz[i] *= d;
      this.vy[i] = this.vy[i] * d + this.ay[i] * h;
      this.px[i] += this.vx[i] * h; this.py[i] += this.vy[i] * h; this.pz[i] += this.vz[i] * h;
      this.rot[i] += this.rotV[i] * h;
    }
  }

  // pack alive particles into GPU buffers; camE = camera.matrixWorldInverse.elements (optional, for velocity-aligned quads)
  flush(camE) {
    const max = this.max;
    const pos = this.gpuPos, sr = this.gpuSizeRot, col = this.gpuColor, kd = this.gpuKind;
    const { px, py, pz, vx, vy, vz, age, life, s0, s1, a0, r, g, b, rot, kind } = this;
    const align = this.alignVel && !!camE;
    let n = 0;
    for (let i = 0; i < max; i++) {
      const l = life[i];
      if (l <= 0) continue;
      const t = age[i] / l;
      if (t >= 1) { life[i] = 0; continue; }
      const e = 1 - (1 - t) * (1 - t);
      const size = s0[i] + (s1[i] - s0[i]) * e;
      const alpha = a0[i] * Math.min(1, 0.18 + t * 14) * Math.pow(1 - t, 1.35);
      if (alpha <= 0.004 || size <= 0.0005) continue;
      const x = px[i], y = py[i], z = pz[i];
      let rt = rot[i];
      const cr = r[i], cg = g[i], cb = b[i], kk = kind[i];
      if (align && kk < 0.5) {
        // local +Y maps to view dir (-sin rot, cos rot); rotate so the streak follows the screen-projected velocity
        const x0 = camE[0] * x + camE[4] * y + camE[8] * z + camE[12];
        const y0 = camE[1] * x + camE[5] * y + camE[9] * z + camE[13];
        const z0 = camE[2] * x + camE[6] * y + camE[10] * z + camE[14];
        const pvx = camE[0] * vx[i] + camE[4] * vy[i] + camE[8] * vz[i];
        const pvy = camE[1] * vx[i] + camE[5] * vy[i] + camE[9] * vz[i];
        const pvz = camE[2] * vx[i] + camE[6] * vy[i] + camE[10] * vz[i];
        const negz = -z0 > 0.05 ? -z0 : 0.05;
        let dx = pvx * negz + x0 * pvz;
        let dy = pvy * negz + y0 * pvz;
        let m2 = dx * dx + dy * dy;
        if (m2 < 1e-3) { dx = x0; dy = y0; m2 = dx * dx + dy * dy; }   // on-axis radial fallback
        if (m2 < 1e-5) { dx = 0; dy = -1; }
        rt = Math.atan2(-dx, dy);
      }
      for (let k = 0; k < 4; k++) {
        const o = n * 4 + k;
        pos[o * 3] = x; pos[o * 3 + 1] = y; pos[o * 3 + 2] = z;
        sr[o * 2] = size; sr[o * 2 + 1] = rt;
        col[o * 4] = cr; col[o * 4 + 1] = cg; col[o * 4 + 2] = cb; col[o * 4 + 3] = alpha;
        kd[o] = kk;
      }
      n++;
    }
    this.aliveCount = n;
    this.geometry.setDrawRange(0, n * 6);
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.posAttr.needsUpdate = true;
      this.srAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.kindAttr.needsUpdate = true;
    }
  }
}

function additiveOrder(material) {
  return material.blending === THREE.AdditiveBlending ? 12 : 11;
}

// local point -> world using matrix elements (no allocation)
const _p = { x: 0, y: 0, z: 0 };
function localToWorld(m, x, y, z) {
  const e = m.elements;
  _p.x = e[0] * x + e[4] * y + e[8] * z + e[12];
  _p.y = e[1] * x + e[5] * y + e[9] * z + e[13];
  _p.z = e[2] * x + e[6] * y + e[10] * z + e[14];
  return _p;
}

// ------------------------------------------------------------------ fx system
export const FX_CAPACITY = Object.freeze({ smoke: 96, spark: 128, nitro: 96, total: 320 });

export function createFx(scene) {
  const puffTex = makePuffTexture();
  const sparkTex = makeSparkTexture();
  const flashTex = makeFlashTexture();
  const wakeTex = makeWakeTexture();

  //                       mapA     mapB      add    sizeMul aspect near       far
  const smokeMat = makePoolMaterial(puffTex, puffTex, false, 2.6, 1.0, 1.8, 5.2, 110, 190);
  const sparkMat = makePoolMaterial(sparkTex, flashTex, true, 2.5, 1.0, 0.35, 1.6, 140, 230);
  const nitroMat = makePoolMaterial(wakeTex, wakeTex, true, 1.7, 3.6, 0.35, 1.6, 140, 230);

  const smoke = new ParticlePool(96, smokeMat);
  const spark = new ParticlePool(128, sparkMat, true);    // ember streaks follow screen-projected velocity
  const nitro = new ParticlePool(96, nitroMat, true);
  scene.add(smoke.mesh, spark.mesh, nitro.mesh);

  const fx = {
    smoke, spark, nitro,
    lastSimTime: 0,
    lastHitSeq: -1,
    smokeAcc: 0, sparkAcc: 0, nitroAcc: 0,
    wheelFlip: 0, sideFlip: 0,
    cuRem: -1,            // >= 0 only during sim catch-up: emit from the hero's pose `cuRem` seconds ago (historical origin)
    _hadParticles: false,

    reset(hitSeq) {
      smoke.clear(); spark.clear(); nitro.clear();
      this.smokeAcc = 0; this.sparkAcc = 0; this.nitroAcc = 0;
      this.lastHitSeq = hitSeq === undefined ? -1 : hitSeq;
      this.lastSimTime = 0;
      this.wheelFlip = 0; this.sideFlip = 0;
      this.cuRem = -1;
    },

    stats() {
      return { smoke: smoke.aliveCount, spark: spark.aliveCount, nitro: nitro.aliveCount, total: smoke.aliveCount + spark.aliveCount + nitro.aliveCount, cap: 320 };
    },

    // emit point in hero-local coordinates -> world; during catch-up reconstructs where the hero was `cuRem` s ago
    // so particles spawned then and stepped forward end up along the car's real trajectory instead of ahead of it
    _origin(ctx, lx, ly, lz) {
      if (this.cuRem < 0) return localToWorld(ctx.hero.matrixWorld, lx, ly, lz);
      const p = ctx.player;
      const rem = this.cuRem;
      const f = ctx.roadFrame(p.z + p.v * rem);        // earlier position was further back (+z)
      const lv = (p.latV || 0) * clamp(1 - rem * 0.99, 0.45, 1);
      const lath = clamp(p.lat - lv * rem, -6.4, 6.4);
      _p.x = f.x + f.rx * (lath + lx) - f.tx * lz;
      _p.y = f.y + ly;
      _p.z = f.z + f.rz * (lath + lx) - f.tz * lz;
      return _p;
    },

    // --- emission helpers -------------------------------------------------
    _puff(ctx, side, sandW, aMul) {
      const p = ctx.player;
      const v = p.v;
      const m = ctx.hero.matrixWorld;
      const sx = side * 1.02;
      const o = this._origin(ctx, sx, 0.20, 1.38 + (Math.random() - 0.5) * 0.32);
      const inh = 0.80 + Math.random() * 0.07;
      const rx = Math.random() - 0.5, rz = Math.random() - 0.5;
      const slip = clamp((p.latV || 0) / 8, -1, 1);                // slide direction (-1..1)
      const kick = (1.0 + Math.random() * 2.0) * Math.abs(slip);   // 1-3 m/s thrown outward, away from the slide
      const vx = ctx.ftx * v * inh + ctx.frx * (rx * 1.6 - slip * kick);
      const vz = ctx.ftz * v * inh + ctx.frz * (rz * 1.6 - slip * kick);
      const vy = 1.5 + Math.random() * 2.2;
      const life = 0.9 + Math.random() * 0.6;
      // quad width = size * 2.6 -> birth ~1.1-1.3 m, dissipation ~3.7-4.5 m (radius ~0.55 -> ~2.2 m, <= 2.5 m spec)
      const s0 = 0.42 + Math.random() * 0.08;
      const s1 = 1.42 + Math.random() * 0.32;
      const a0 = lerp(0.36, 0.32, sandW) * aMul;
      // slightly HDR warm white so low-alpha puffs still read as bright tire smoke over dark asphalt
      const r = lerp(1.24, 1.08 + Math.random() * 0.06, sandW);
      const g = lerp(1.16 + Math.random() * 0.05, 0.84 + Math.random() * 0.06, sandW);
      const b = lerp(1.04 + Math.random() * 0.06, 0.54 + Math.random() * 0.07, sandW);
      smoke.spawn(o.x, o.y, o.z, vx, vy, vz, life, s0, s1, a0, r, g, b,
        Math.random() * 6.283, (Math.random() - 0.5) * 0.55, 0.9, 1.15, 0);
    },

    _nitroBit(ctx) {
      const p = ctx.player;
      const m = ctx.hero.matrixWorld, e = m.elements;
      this.sideFlip ^= 1;
      const sx = this.sideFlip ? 0.16 : -0.16;
      const o = this._origin(ctx, sx + (Math.random() - 0.5) * 0.04, 0.27 + (Math.random() - 0.5) * 0.03, 2.44 + Math.random() * 0.14);
      const back = 22 + Math.random() * 8;               // 22-30 m/s backwards relative to the car (streams past the chase cam)
      const carry = 0.88 + Math.random() * 0.06;
      const jx = (Math.random() - 0.5) * 1.2, jy = (Math.random() - 0.5) * 0.8;
      const vx = ctx.ftx * p.v * carry + e[8] * back + jx;
      const vy = e[9] * back + jy + 0.4;
      const vz = ctx.ftz * p.v * carry + e[10] * back + jx * 0.5;
      const life = 0.18 + Math.random() * 0.16;
      const s0 = 0.085 + Math.random() * 0.035;
      const s1 = 0.17 + Math.random() * 0.07;            // half-width = 0.85*size -> ~0.15..0.40 m wide, 0.5..1.4 m long streamer
      const hot = Math.random() < 0.22;
      const r = (hot ? 0.66 : 0.20) + Math.random() * 0.08;
      const g = (hot ? 0.86 : 0.56) + Math.random() * 0.10;
      const b = 1.0;
      nitro.spawn(o.x, o.y, o.z, vx, vy, vz, life, s0, s1, 0.40, r, g, b,
        0, 0, 0.4, 1.2, 0);
    },

    _scrapeSpark(ctx, side) {
      const p = ctx.player;
      const m = ctx.hero.matrixWorld;
      const o = this._origin(ctx, side * 1.10, 0.34 + Math.random() * 0.62, (Math.random() * 2 - 1) * 1.9);
      const c0 = 0.50 + Math.random() * 0.22;
      const away = 2.0 + Math.random() * 3.4;   // kicked up and inward so sparks clear the bodywork
      const up = 1.8 + Math.random() * 3.8;
      const tan = (Math.random() - 0.5) * 3.0;
      const vx = ctx.ftx * p.v * c0 - ctx.frx * side * away + ctx.frx * tan;
      const vz = ctx.ftz * p.v * c0 - ctx.frz * side * away + ctx.frz * tan;
      const vy = up;
      const life = 0.26 + Math.random() * 0.24;
      const s0 = 0.080 + Math.random() * 0.080;
      spark.spawn(o.x, o.y, o.z, vx, vy, vz, life, s0, s0 * 0.45, 0.95,
        1.0, 0.60 + Math.random() * 0.28, 0.18 + Math.random() * 0.18,
        0, 0, -13.0, 0.8, 0);
    },

    _hitBurst(ctx, hf, hitAge) {
      const p = ctx.player;
      const kind = hf.kind === 2 ? 2 : 1;
      const side = (hf.side >= 0 ? 1 : -1) || 1;
      const strength = clamp(hf.strength || 1, 0.5, 1.2);
      const zHit = p.z + p.v * hitAge;
      const f = ctx.roadFrame(zHit);
      const hx = f.x, hy = f.y, hz = f.z, hrx = f.rx, hrz = f.rz;
      const ftx = ctx.ftx, ftz = ctx.ftz;
      const latHit = kind === 1 ? side * 6.0 : p.lat;
      const fly = kind === 1 ? -side : side;               // lateral direction sparks are thrown (+ = right)
      const contactLat = kind === 1 ? side * 6.95 : latHit - fly * 1.05;
      const baseX = hx + hrx * contactLat, baseZ = hz + hrz * contactLat;
      const cnt = 14 + Math.round(strength * 6);           // 14-20 sparks
      for (let k = 0; k < cnt; k++) {
        const along = (Math.random() * 2 - 1) * 1.9;
        const px = baseX + ftx * along, pz = baseZ + ftz * along;
        const py = hy + 0.70 + Math.random() * 0.56;
        const carry = 0.36 + Math.random() * 0.26;
        const away = 3.2 + Math.random() * 5.4 * strength;   // inward + upward arc, clear of the bodywork
        const up = 3.2 + Math.random() * 5.0 * strength;
        const tan = (Math.random() - 0.5) * 5.5;
        const vx = ftx * p.v * carry + hrx * fly * away + ftx * tan;
        const vz = ftz * p.v * carry + hrz * fly * away + ftz * tan;
        const vy = up;
        const life = 0.44 + Math.random() * 0.24;
        const s0 = 0.115 + Math.random() * 0.125;
        const si = spark.spawn(px, py, pz, vx, vy, vz, life, s0, s0 * 0.38, 1.0,
          1.0, 0.52 + Math.random() * 0.34, 0.12 + Math.random() * 0.22,
          0, 0, -14.0, 0.9, 0);
        if (hitAge > 0.004) spark.advanceOne(si, hitAge);
      }
      // flash burst
      for (let k = 0; k < 2; k++) {
        const along = (k === 0 ? -0.6 : 0.7);
        const px = baseX + ftx * along, pz = baseZ + ftz * along;
        const py = hy + 1.30 + k * 0.32;
        const fi = spark.spawn(px, py, pz, ftx * p.v * 0.62, 0.6, ftz * p.v * 0.62, 0.19 + k * 0.03,
          1.45 + k * 0.2, 3.1 + k * 0.5, 0.92, 1.0, 0.68, 0.36,
          Math.random() * 6.283, 0, 0.0, 0.5, 1);
        if (hitAge > 0.004) spark.advanceOne(fi, hitAge);
      }
    },

    _emitContinuous(sdt, ctx, t) {
      const p = ctx.player;
      const v = p.v, av = Math.abs(v);
      const hb = !!p.handbrake && av > 8;
      const driftOn = (p.drift || 0) > 0.12;
      const off = !!p.offroad && av > 10;

      // ---- tire smoke / offroad dust
      if (hb || driftOn || off) {
        const driftAmt = clamp(p.drift || 0, 0, 1);
        let perWheel = 0;
        if (hb) perWheel = Math.max(perWheel, 8);                                  // straight handbrake: 16/s total
        if (driftOn) perWheel = Math.max(perWheel, 5 + driftAmt * 7);              // drift: 10-24/s total
        if (off) perWheel = Math.max(perWheel, 5 + 5 * clamp(av / 30, 0, 1));      // offroad dust: 10-20/s total
        this.smokeAcc += perWheel * 2 * sdt;
        const sandW = off ? ((hb || driftOn) ? 0.5 : 1.0) : 0;
        const aMul = driftOn || hb ? 1.0 : 0.86;
        let guard = 0;
        while (this.smokeAcc >= 1 && guard++ < 24) {
          this.smokeAcc -= 1;
          this.wheelFlip ^= 1;
          this._puff(ctx, this.wheelFlip ? 1 : -1, sandW, aMul);
        }
        if (this.smokeAcc > 2) this.smokeAcc = 2;
      } else {
        this.smokeAcc = 0;
      }

      // ---- continuous guardrail scrape sparks
      if (ctx.state.railContact && av > 6) {
        const side = ctx.state.railSide || (p.lat > 1 ? 1 : -1);
        this.sparkAcc += (34 + av * 1.3) * sdt;
        let guard = 0;
        while (this.sparkAcc >= 1 && guard++ < 16) {
          this.sparkAcc -= 1;
          this._scrapeSpark(ctx, side);
        }
        if (this.sparkAcc > 2) this.sparkAcc = 2;
      } else {
        this.sparkAcc = 0;
      }

      // ---- nitro wake: 2-4 particles per 60fps frame
      if (p.nitroActive && av > 4) {
        this.nitroAcc += 270 * sdt;      // ~4.5 streamer quads per 60 fps frame
        let guard = 0;
        while (this.nitroAcc >= 1 && guard++ < 20) {
          this.nitroAcc -= 1;
          this._nitroBit(ctx);
        }
        if (this.nitroAcc > 2) this.nitroAcc = 2;
      } else {
        this.nitroAcc = 0;
      }
    },

    // ctx: { player, state, hero, fx, fy, fz, ftx, fty, ftz, frx, frz, fwd..., roadFrame }
    update(t, dt, ctx) {
      const phase = ctx.state.phase;
      // ---- detect sim catch-up (sim stepped without visual updates, e.g. renderNow after stepGame loop / reset)
      let simDt = 0;
      if (phase === 'racing') {
        const d = ctx.state.time - this.lastSimTime;
        if (d < -1e-4) {
          // sim was reset without fx.reset(): clear and resync
          smoke.clear(); spark.clear(); nitro.clear();
          this.smokeAcc = 0; this.sparkAcc = 0; this.nitroAcc = 0;
          this.lastHitSeq = ctx.player.hitFx ? ctx.player.hitFx.seq : -1;
        } else {
          simDt = clamp(d, 0, 0.8);
        }
      } else if (phase === 'ready' && ctx.state.time === 0 && this.lastSimTime > 0.01) {
        // restart to ready (not used by resetRace, which calls reset directly)
        this.lastSimTime = 0;
      }
      this.lastSimTime = ctx.state.time;
      const ageDt = clamp(dt, 0, 0.05);

      if (phase === 'racing' && simDt > ageDt * 1.6) {
        // catch-up: emit + integrate over the missed interval in small substeps using the current state snapshot
        const hf = ctx.player.hitFx;
        let hitAge = -1;
        if (hf && hf.seq !== this.lastHitSeq) hitAge = clamp(ctx.state.time - hf.time, 0, 0.6);
        let span = Math.min(simDt, 0.55);
        if (hitAge >= 0 && hitAge <= 0.55) span = Math.max(0.05, simDt - hitAge);
        const pre = Math.max(0, simDt - span);
        if (pre > 0) { smoke.step(pre); spark.step(pre); nitro.step(pre); }
        const sub = Math.max(1, Math.min(30, Math.ceil(span / Math.max(ageDt, 1 / 120))));
        const sdt = span / sub;
        // the hero is frozen at its current pose during catch-up: each substep emits from the pose the car had
        // (sub - s) * sdt seconds ago, then all particles are stepped forward, so smoke/nitro/sparks end up
        // trailing behind + outside the car along its real path exactly as they would in real-time play
        for (let s = 0; s < sub; s++) {
          this.cuRem = (sub - s) * sdt;
          this._emitContinuous(sdt, ctx, t);
          smoke.step(sdt); spark.step(sdt); nitro.step(sdt);
        }
        this.cuRem = -1;
      } else {
        if (phase === 'racing') this._emitContinuous(ageDt, ctx, t);
        smoke.step(ageDt); spark.step(ageDt); nitro.step(ageDt);
      }

      // ---- hit bursts (guardrail impacts + car contact), emitted once per pulse
      const hf = ctx.player.hitFx;
      if (hf) {
        if (this.lastHitSeq === -1) this.lastHitSeq = hf.seq;
        if (hf.seq !== this.lastHitSeq) {
          this.lastHitSeq = hf.seq;
          const hitAge = phase === 'racing' ? Math.max(0, ctx.state.time - (hf.time || 0)) : 0;
          if (hitAge <= 0.5) this._hitBurst(ctx, hf, hitAge);
        }
      }

      // camera inverse for screen-projected velocity alignment of streak quads (in-place, no allocation)
      let camE = null;
      if (ctx.camera) {
        ctx.camera.updateMatrixWorld();
        ctx.camera.matrixWorldInverse.copy(ctx.camera.matrixWorld).invert();
        camE = ctx.camera.matrixWorldInverse.elements;
      }
      smoke.flush(null); spark.flush(camE); nitro.flush(camE);
    },
  };
  return fx;
}
