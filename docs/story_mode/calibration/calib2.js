const http = require('http'); const fs = require('fs'); const path = require('path');
const puppeteer = require('C:/Users/macan/Desktop/ai-projects/racing_film/web/node_modules/puppeteer-core');
const ROOT = path.resolve('C:/Users/macan/Desktop/ai-projects/racing_film/web');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
function startServer() { return new Promise((resolve) => { const srv = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; } if (p === '/') { res.writeHead(302, { Location: '/play.html' }); res.end(); return; } const file = path.join(ROOT, p); if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; } fs.readFile(file, (err, data) => { if (err) { res.writeHead(404); res.end('not found'); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); }); }); srv.listen(0, '127.0.0.1', () => resolve(srv)); }); }
(async () => {
  const srv = await startServer(); const port = srv.address().port;
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${port}/play.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction('window.__ready === true', { timeout: 90000, polling: 500 });
  console.log('page ready');
  const run = async (cfg) => page.evaluate((cfg) => {
    const G = window.__game; const dt = 1 / 60; const p = G.player;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    G.resetRace();
    if (cfg.startS) {
      const off = [4, 4, 11, 18, 18, 25, 25], lanes = [-1.9, 1.9, -1.9, 1.9, -1.9, 1.9, -1.9];
      p.z = -cfg.startS + 11; p.lat = 1.9; p.v = 0;
      for (let i = 0; i < G.aiCars.length; i++) { const ai = G.aiCars[i]; ai.z = -cfg.startS + off[i]; ai.lat = lanes[i]; ai.targetLat = lanes[i]; ai.v = 0; ai.latV = 0; ai.finished = false; ai.finishTime = 0; }
    }
    let maxLatV = 0, steps = 0, minLat = 99, maxLat = -99;
    const splits = [0, 0, 0];
    let nitroUsed = false, railTouched = 0;
    while (G.state.phase === 'racing' && steps < 60 * 200) {
      const z = p.z, v = p.v, lat = p.lat, latV = p.latV || 0;
      const kNow = G.roadCurv(z);
      // racing line target (approximate AI line)
      let tLat = 0;
      if (cfg.line) {
        const n = (zz) => Math.max(-1, Math.min(1, G.roadCurv(zz) * 144 / 5.2));
        const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        let cn = 0; if (z <= -14) cn = n(z) * sm(-14, -90, z);
        tLat = Math.max(-2.7, Math.min(2.7, 3.4 * cn - 2.2 * n(z - 34)));
      }
      const err = tLat - lat;
      const steer = err * (cfg.kLat || 1.5) - latV * (cfg.kLatV || 0.45);
      G.keys.KeyD = steer > 0.25; G.keys.KeyA = steer < -0.25;
      // speed target from cornerSpeedAt * factor
      let target = G.cornerSpeedAt(z) * cfg.factor;
      if (cfg.cap) target = Math.min(target, cfg.cap);
      let wantBrake = false, wantThrottle = true, wantNitro = false;
      if (cfg.kind === 'qa') {
        wantThrottle = true; wantBrake = false;
        wantNitro = p.nitro > 0.25 && Math.abs(lat) < 2.5;
      } else {
        const kappa = Math.abs(kNow);
        const k2 = Math.abs(G.roadCurv(z - 20));
        if (cfg.nitro && kappa < (cfg.nitroK || 0.0028) && k2 < (cfg.nitroK2 || 0.0035) && Math.abs(lat) < 2.4 && !p.nitroLock && p.nitro > (cfg.nitroMin || 0.1)) wantNitro = true;
        if (v > target * (cfg.brakeTol || 1.01)) { wantBrake = true; wantThrottle = false; }
        else if (v < target * (cfg.accelTol || 0.98)) { wantThrottle = true; wantBrake = false; }
        else { wantThrottle = false; wantBrake = false; }
      }
      G.keys.KeyW = wantThrottle; G.keys.KeyS = wantBrake; G.keys.ShiftLeft = wantNitro;
      const wasContact = G.state.railContact;
      G.stepGame(dt); steps++;
      if (!wasContact && G.state.railContact) railTouched++;
      if (p.nitroActive) nitroUsed = true;
      if (Math.abs(latV) > maxLatV) maxLatV = Math.abs(latV);
      if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
      for (let i = 0; i < 3; i++) if (!splits[i] && G.state.splits[i] > 0) splits[i] = +G.state.splits[i].toFixed(2);
    }
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    return { label: cfg.label, phase: G.state.phase, ft: +G.state.finishTime.toFixed(2), pos: G.state.pos, railHit: G.state.railHit, railContactStarts: railTouched, crashHit: G.state.crashHit, splits, top: +G.state.topSpeed.toFixed(1), nitro: nitroUsed, latRange: [+minLat.toFixed(1), +maxLat.toFixed(1)], ai: G.aiCars.map((a) => a.name + ':' + (a.finished ? a.finishTime.toFixed(2) : 'dnf@' + a.z.toFixed(0))).join(' ') };
  }, cfg);

  const tests = [];
  for (const f of [1.0, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8]) tests.push({ kind: 'profile', factor: f, nitro: true, nitroMin: 0.1, line: false, kLat: 1.5, kLatV: 0.45, label: `center prof f=${f} N2O` });
  for (const f of [1.0, 1.1, 1.2, 1.3, 1.4, 1.5]) tests.push({ kind: 'profile', factor: f, nitro: true, nitroMin: 0.1, line: true, kLat: 1.8, kLatV: 0.5, label: `line prof f=${f} N2O` });
  for (const f of [1.1, 1.2, 1.3, 1.4]) tests.push({ kind: 'profile', factor: f, nitro: false, line: true, kLat: 1.8, kLatV: 0.5, label: `line prof f=${f} noN2O` });
  for (const cfg of tests) console.log(JSON.stringify(await run(cfg)));
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
