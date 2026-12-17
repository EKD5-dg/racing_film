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
  const run = async (cfg) => page.evaluate((cfg) => {
    const G = window.__game; const dt = 1 / 60; const p = G.player;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    G.resetRace();
    const off = [4, 4, 11, 18, 18, 25, 25], lanes = [-1.9, 1.9, -1.9, 1.9, -1.9, 1.9, -1.9];
    p.z = -cfg.startS + 11; p.lat = 1.9; p.v = 0;
    for (let i = 0; i < G.aiCars.length; i++) { const ai = G.aiCars[i]; ai.z = -cfg.startS + off[i]; ai.lat = lanes[i]; ai.targetLat = lanes[i]; ai.v = 0; ai.latV = 0; ai.finished = false; ai.finishTime = 0; }
    const init = { playerS: -(p.z), aiS: G.aiCars.map(a => +(-a.z).toFixed(1)) };
    let steps = 0, firstHitAt = null, firstContactAt = null;
    while (G.state.phase === 'racing' && steps < 60 * cfg.secs) {
      if (cfg.mode === 'throttle') G.keys.KeyW = true;
      if (cfg.mode === 'qa') {
        const lat = p.lat, latV = p.latV || 0; const steer = (0 - lat) * 1.3 - latV * 0.38;
        G.keys.KeyD = steer > 0.25; G.keys.KeyA = steer < -0.25; G.keys.KeyW = true;
      }
      G.stepGame(dt); steps++;
      if (firstHitAt === null && G.state.railHit > 0) firstHitAt = +(steps * dt).toFixed(2);
      if (firstContactAt === null && G.state.crashHit > 0) firstContactAt = +(steps * dt).toFixed(2);
    }
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    return { label: cfg.label, startS: cfg.startS, init, t: +(steps * dt).toFixed(2), playerS: +(-p.z).toFixed(1), playerV: +p.v.toFixed(1), pos: G.state.pos, railHit: G.state.railHit, crashHit: G.state.crashHit, firstHitAt, firstContactAt, aiS: G.aiCars.map(a => +(-a.z).toFixed(1)) };
  }, cfg);
  for (const cfg of [
    { label: 'ch1@880 idle 3s', startS: 880, secs: 3, mode: 'idle' },
    { label: 'ch1@880 throttle 3s', startS: 880, secs: 3, mode: 'throttle' },
    { label: 'ch1@880 qa 5s', startS: 880, secs: 5, mode: 'qa' },
    { label: 'ch2@1780 throttle 3s', startS: 1780, secs: 3, mode: 'throttle' },
  ]) console.log(JSON.stringify(await run(cfg)));
  await browser.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
