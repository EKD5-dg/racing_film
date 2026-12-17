// Temporary calibration harness (read-only against the game files).
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('C:/Users/macan/Desktop/ai-projects/racing_film/web/node_modules/puppeteer-core');

const ROOT = require('path').resolve('C:/Users/macan/Desktop/ai-projects/racing_film/web');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };

function startServer() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (p === '/') { res.writeHead(302, { Location: '/play.html' }); res.end(); return; }
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

async function main() {
  const srv = await startServer();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${port}/play.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 90000, polling: 500 });
  console.log('page ready');

  const run = async (cfg) => page.evaluate((cfg) => {
    const G = window.__game;
    const dt = 1 / 60;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    G.resetRace();
    // optional chapter reposition
    if (cfg.startS) {
      const off = [4, 4, 11, 18, 18, 25, 25];
      const lanes = [-1.9, 1.9, -1.9, 1.9, -1.9, 1.9, -1.9];
      G.player.z = -cfg.startS + 11; G.player.lat = 1.9; G.player.v = 0;
      for (let i = 0; i < G.aiCars.length; i++) {
        const ai = G.aiCars[i];
        ai.z = -cfg.startS + off[i]; ai.lat = lanes[i]; ai.targetLat = lanes[i]; ai.v = 0;
        ai.latV = 0; ai.finished = false; ai.finishTime = 0;
      }
    }
    const p = G.player;
    let railHit = 0, maxLat = 0, brakeTime = 0, nitroTime = 0, steps = 0;
    const splits = [0, 0, 0];
    let prevNitro = false;
    const aiMax = cfg.startS ? 240 : 240;
    while (G.state.phase === 'racing' && steps < 60 * aiMax) {
      const z = p.z;
      const s = -z;
      const v = p.v;
      const lat = p.lat, latV = p.latV || 0;
      // steering toward target lat (0 for clean; 0 for QA)
      const steer = (0 - lat) * 1.3 - latV * 0.38;
      G.keys.KeyD = steer > 0.25;
      G.keys.KeyA = steer < -0.25;
      let wantBrake = false;
      let wantThrottle = true;
      let wantNitro = false;
      if (cfg.kind === 'qa') {
        wantNitro = cfg.nitro === true && p.nitro > 0.25 && Math.abs(lat) < 2.5;
      } else {
        // clean/braking driver
        const cs = G.cornerSpeedAt(z) * cfg.factor;
        // lookahead: min corner speed in next 20-65 m
        let target = cs;
        const look = cfg.look || 30;
        for (let d = 10; d <= look; d += 10) {
          const c2 = G.cornerSpeedAt(z - d) * cfg.factor;
          if (c2 < target) target = c2;
        }
        // straight / low curvature allows top speed, optionally nitro
        const kappa = Math.abs(G.roadCurv(z));
        const kAhead = Math.abs(G.roadCurv(z - 25));
        const kAhead2 = Math.abs(G.roadCurv(z - 45));
        if (cfg.nitro && kappa < 0.0025 && kAhead < 0.003 && kAhead2 < 0.003 && Math.abs(lat) < 2.2 && p.nitro > (cfg.nitroMin || 0.15) && !p.nitroLock) {
          wantNitro = true;
        }
        if (v > target * (cfg.brakeTol || 1.02)) { wantBrake = true; wantThrottle = false; }
        else if (v < target * (cfg.accelTol || 0.97)) { wantThrottle = true; wantBrake = false; }
        else { wantThrottle = false; wantBrake = false; }
      }
      G.keys.KeyW = wantThrottle;
      G.keys.KeyS = wantBrake;
      G.keys.ShiftLeft = wantNitro;
      G.stepGame(dt);
      steps++;
      if (G.state.railHit > railHit) railHit = G.state.railHit;
      if (Math.abs(p.lat) > maxLat) maxLat = Math.abs(p.lat);
      if (wantBrake) brakeTime += dt;
      if (p.nitroActive) nitroTime += dt;
      for (let i = 0; i < 3; i++) if (!splits[i] && G.state.splits[i] > 0) splits[i] = G.state.splits[i];
    }
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    return {
      cfg,
      phase: G.state.phase,
      finishTime: +G.state.finishTime.toFixed(2),
      time: +G.state.time.toFixed(2),
      pos: G.state.pos,
      railHit: G.state.railHit,
      crashHit: G.state.crashHit,
      splits: splits.map((x) => +x.toFixed(2)),
      topSpeed: +G.state.topSpeed.toFixed(1),
      maxLat: +maxLat.toFixed(2),
      brakeTime: +brakeTime.toFixed(1),
      nitroTime: +nitroTime.toFixed(1),
      aiFin: G.aiCars.map((a) => ({ n: a.name, z: +a.z.toFixed(1), fin: a.finished, ft: +a.finishTime.toFixed(2) })),
    };
  }, cfg);

  const out = [];
  // 1 QA baseline
  out.push(await run({ kind: 'qa', nitro: true, startS: 0, label: 'QA auto+nitro' }));
  out.push(await run({ kind: 'qa', nitro: false, startS: 0, label: 'QA auto no nitro' }));
  // 2 clean drivers with no nitro, factors
  for (const f of [0.6, 0.7, 0.8, 0.9, 1.0, 1.1]) {
    out.push(await run({ kind: 'clean', factor: f, startS: 0, nitro: false, look: 40, label: `clean noN2O f=${f}` }));
  }
  // 3 clean + nitro
  for (const f of [0.7, 0.8, 0.9, 1.0]) {
    out.push(await run({ kind: 'clean', factor: f, startS: 0, nitro: true, look: 40, nitroMin: 0.12, label: `clean N2O f=${f}` }));
  }
  // 4 ch2 segment from 1780 clean variants
  for (const f of [0.85, 1.0, 1.1]) {
    out.push(await run({ kind: 'clean', factor: f, startS: 1780, nitro: true, look: 40, nitroMin: 0.12, label: `ch2seg clean N2O f=${f}` }));
  }
  for (const r of out) {
    console.log(JSON.stringify(r));
  }
  await browser.close();
  srv.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
