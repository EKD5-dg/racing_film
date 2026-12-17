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
    let steps = 0, contactStarts = 0, nitroLockEvents = 0, prevLock = false;
    const splits = [0, 0, 0];
    let done = false;
    const maxT = cfg.maxT || 200;
    while (G.state.phase === 'racing' && steps < 60 * maxT) {
      if (cfg.kind !== 'idle') {
        const z = p.z, v = p.v, lat = p.lat, latV = p.latV || 0;
        const steer = (0 - lat) * 1.5 - latV * 0.45;
        G.keys.KeyD = steer > 0.25; G.keys.KeyA = steer < -0.25;
        let wantBrake = false, wantThrottle = true, wantNitro = false;
        if (cfg.kind === 'qa') {
          wantNitro = cfg.nitro && p.nitro > 0.25 && Math.abs(lat) < 2.5;
        } else {
          const target = G.cornerSpeedAt(z) * cfg.factor;
          const kappa = Math.abs(G.roadCurv(z)), k2 = Math.abs(G.roadCurv(z - 20));
          if (cfg.nitro && kappa < 0.0028 && k2 < 0.0035 && Math.abs(lat) < 2.4 && !p.nitroLock && p.nitro > 0.1) wantNitro = true;
          if (v > target * 1.01) { wantBrake = true; wantThrottle = false; }
          else if (v < target * 0.98) { wantThrottle = true; wantBrake = false; }
          else { wantThrottle = false; wantBrake = false; }
        }
        G.keys.KeyW = wantThrottle; G.keys.KeyS = wantBrake; G.keys.ShiftLeft = wantNitro;
      } else { for (const k of Object.keys(G.keys)) G.keys[k] = false; }
      const wasContact = G.state.railContact;
      G.stepGame(dt); steps++;
      if (!wasContact && G.state.railContact) contactStarts++;
      if (!prevLock && p.nitroLock) nitroLockEvents++;
      prevLock = p.nitroLock;
      for (let i = 0; i < 3; i++) if (!splits[i] && G.state.splits[i] > 0) splits[i] = +G.state.splits[i].toFixed(2);
    }
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    const ai = {};
    for (const a of G.aiCars) ai[a.name] = { fin: a.finished, ft: +(a.finishTime || 0).toFixed(2), z: +a.z.toFixed(1) };
    return { label: cfg.label, startS: cfg.startS || 0, phase: G.state.phase, time: +G.state.time.toFixed(2), ft: +(G.state.finishTime || 0).toFixed(2), pos: G.state.pos, railHit: G.state.railHit, contactStarts, crashHit: G.state.crashHit, nitroLockEvents, splits, top: +G.state.topSpeed.toFixed(1), z: +p.z.toFixed(1), ai };
  }, cfg);

  const tests = [
    { kind: 'idle', label: 'full idle 0', startS: 0, maxT: 140 },
    { kind: 'qa', nitro: true, label: 'full QA+nitro', startS: 0, maxT: 120 },
    { kind: 'qa', nitro: false, label: 'full QA noN2O', startS: 0, maxT: 120 },
    { kind: 'profile', factor: 1.0, nitro: true, label: 'full clean prof f=1.0 N2O', startS: 0 },
    { kind: 'profile', factor: 1.05, nitro: true, label: 'full clean prof f=1.05 N2O', startS: 0 },
    { kind: 'profile', factor: 1.1, nitro: true, label: 'full clean prof f=1.1 N2O', startS: 0 },
    { kind: 'profile', factor: 1.15, nitro: true, label: 'full clean prof f=1.15 N2O', startS: 0 },
    { kind: 'profile', factor: 1.05, nitro: false, label: 'full clean prof f=1.05 noN2O', startS: 0 },
    { kind: 'profile', factor: 1.1, nitro: false, label: 'full clean prof f=1.1 noN2O', startS: 0 },
    { kind: 'profile', factor: 1.15, nitro: false, label: 'full clean prof f=1.15 noN2O', startS: 0 },
    { kind: 'idle', label: 'ch2seg1780 idle', startS: 1780, maxT: 140 },
    { kind: 'profile', factor: 1.0, nitro: true, label: 'ch2seg1780 clean f=1.0 N2O', startS: 1780 },
    { kind: 'profile', factor: 1.05, nitro: true, label: 'ch2seg1780 clean f=1.05 N2O', startS: 1780 },
    { kind: 'profile', factor: 1.1, nitro: true, label: 'ch2seg1780 clean f=1.1 N2O', startS: 1780 },
    { kind: 'profile', factor: 1.1, nitro: false, label: 'ch2seg1780 clean f=1.1 noN2O', startS: 1780 },
    { kind: 'qa', nitro: true, label: 'ch2seg1780 QA+nitro', startS: 1780, maxT: 120 },
  ];
  for (const cfg of tests) {
    const d = await run(cfg);
    const ai = d.ai; const part = `BLUE=${ai.BLUE.fin ? ai.BLUE.ft : 'dnf'} GREEN=${ai.GREEN.fin ? ai.GREEN.ft : 'dnf'} SILVER=${ai.SILVER.fin ? ai.SILVER.ft : 'dnf'} VIOLET=${ai.VIOLET.fin ? ai.VIOLET.ft : 'dnf'} CYAN=${ai.CYAN.fin ? ai.CYAN.ft : 'dnf'}`;
    console.log(`${d.label.padEnd(30)} phase=${d.phase} time=${d.time} ft=${d.ft} pos=${d.pos} railHit=${d.railHit} contact=${d.contactStarts} crash=${d.crashHit} lock=${d.nitroLockEvents} splits=${JSON.stringify(d.splits)} top=${d.top} | ${part}`);
  }
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
