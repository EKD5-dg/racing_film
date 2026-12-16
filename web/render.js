// Render coastal scene frames from headless Edge.
// usage: node render.js --stills 0,4,8        (seconds)
//        node render.js --video 288 --fps 24  (frames into ./frames)
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = __dirname;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };

const args = process.argv.slice(2);
function arg(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
const stills = arg('--stills', null);
const videoFrames = arg('--video', null);
const fps = parseFloat(arg('--fps', '24'));
const outDir = path.resolve(ROOT, arg('--out', 'frames'));

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    res.end(data);
  });
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist',
           '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox',
           '--disable-dev-shm-usage', '--hide-scrollbars', '--force-device-scale-factor=1'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text()); });
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__ready === true', { timeout: 120000 });
  console.log('scene ready');

  if (stills) {
    const times = stills.split(',').map(Number);
    fs.mkdirSync(outDir, { recursive: true });
    for (const t of times) {
      await page.evaluate(tt => window.renderAt(tt), t);
      const name = path.join(outDir, `still_${t.toFixed(2)}.png`);
      await page.screenshot({ path: name, clip: { x: 0, y: 0, width: 1920, height: 1080 } });
      console.log('saved', name);
    }
  }

  if (videoFrames) {
    const n = parseInt(videoFrames, 10);
    const useJpeg = args.includes('--jpeg');
    const ext = useJpeg ? 'jpg' : 'png';
    fs.mkdirSync(outDir, { recursive: true });
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      await page.evaluate(tt => window.renderAt(tt), t);
      const name = path.join(outDir, `f_${String(i).padStart(4, '0')}.${ext}`);
      const opts = { path: name, clip: { x: 0, y: 0, width: 1920, height: 1080 } };
      if (useJpeg) { opts.type = 'jpeg'; opts.quality = 95; }
      await page.screenshot(opts);
      if (i % 48 === 0) {
        const el = (Date.now() - t0) / 1000;
        console.log(`frame ${i}/${n}  ${(el / (i + 1) * 1000).toFixed(0)}ms/frame  elapsed ${el.toFixed(1)}s`);
      }
    }
    console.log('video frames done');
  }

  await browser.close();
  server.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
