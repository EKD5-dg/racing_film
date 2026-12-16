// QA harness for the playable game (Coast Run).
// Usage: node qa_harness.js [--mode quick|full|shots] [--no-shots]
//   quick : load page, zero errors, Enter starts race, W accelerates, R restarts.
//   full  : quick + reverse / handbrake / drift / nitro / steering / gear checks
//           + autopilot full race to finish + HUD liveness + finish restart + shots.
//   shots : load + autopilot race, save screenshots at fixed times into qa_out/.
// Prints a JSON summary on the last line; exit code 0 only when all checks pass.
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ROOT = __dirname;
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(ROOT, 'qa_out');
const argv = process.argv.slice(2);
const modeArg = argv.indexOf('--mode');
const MODE = modeArg >= 0 ? argv[modeArg + 1] : 'full';
const WANT_SHOTS = !argv.includes('--no-shots');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

const checks = [];
function record(name, ok, detail) {
  checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail !== undefined ? ' — ' + detail : ''}`);
}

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox', '--no-sandbox', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String(e && e.message || e)); console.error('[pageerror]', e.message || e); });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const txt = m.text();
      if (/favicon/i.test(txt)) return;
      consoleErrors.push(txt);
      console.error('[console.error]', txt);
    }
  });

  const shot = async (name) => {
    if (!WANT_SHOTS) return;
    await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 86 });
  };

  // clear all tracked keys in page
  const clearKeys = () => page.evaluate(() => {
    const G = window.__game;
    if (!G) return;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
  });

  // reset race + zero input state so one failed test cannot poison the next
  const fresh = () => page.evaluate(() => {
    const G = window.__game;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
    G.resetRace();
    const p = G.player;
    p.throttle = 0; p.brake = 0; p.steer = 0;
  });

  // autopilot chunk inside page: steer toward lane centre, hold throttle, nitro when straight
  const autoChunk = (secs, useNitro) => page.evaluate(({ secs, useNitro }) => {
    const G = window.__game;
    const dt = 1 / 60;
    const n = Math.round(secs / dt);
    for (let i = 0; i < n; i++) {
      if (G.state.phase !== 'racing') break;
      const p = G.player;
      const lat = p.lat, latV = p.latV || 0;
      const steer = (0 - lat) * 1.3 - latV * 0.38;
      G.keys.KeyD = steer > 0.25;
      G.keys.KeyA = steer < -0.25;
      G.keys.KeyW = true;
      G.keys.ShiftLeft = useNitro && p.nitro > 0.25 && Math.abs(lat) < 2.5;
      G.stepGame(dt);
    }
    for (const k of ['KeyA', 'KeyD', 'KeyW', 'ShiftLeft', 'ShiftRight', 'Space', 'KeyS']) G.keys[k] = false;
  }, { secs, useNitro });

  let finishedOk = false;
  const t0 = Date.now();
  try {
    await page.goto(`http://127.0.0.1:${port}/play.html`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction('window.__ready === true', { timeout: 120000 });
    record('page ready', true, `load ${((Date.now() - t0) / 1000).toFixed(1)}s`);

    const boot = await page.evaluate(() => {
      const G = window.__game;
      const c = document.querySelector('canvas');
      return {
        ready: window.__ready === true,
        game: !!(G && G.state && G.player && G.keys && typeof G.resetRace === 'function' && typeof G.stepGame === 'function' && typeof G.renderNow === 'function'),
        canvas: !!c && c.width >= 1280 && c.height >= 720,
        ai: G && G.aiCars ? G.aiCars.length : 0,
        phase: G && G.state ? G.state.phase : 'n/a',
      };
    });
    record('test hooks contract', boot.ready && boot.game, JSON.stringify(boot));
    record('webgl canvas present', boot.canvas);
    record('ai opponents present', boot.ai >= 5, `${boot.ai} AI`);
    record('initial phase ready', boot.phase === 'ready', boot.phase);

    // ---- screenshots only mode: ready + autopilot race frames
    if (MODE === 'shots') {
      await sleep(600);
      await shot('shot_ready.jpg');
      await page.keyboard.press('Enter');
      await page.waitForFunction('window.__game.state.phase === "racing"', { timeout: 5000 });
      const targets = [6, 20, 40, 60, 80, 95];
      let cur = 0;
      for (const T of targets) {
        await autoChunk(T - cur, true);
        cur = T;
        await page.evaluate((t) => window.__game.renderNow(t), T);
        await sleep(120);
        await shot(`shot_${String(T).padStart(2, '0')}s.jpg`);
        const st = await page.evaluate(() => {
          const G = window.__game;
          return { phase: G.state.phase, z: Math.round(G.player.z), kmh: Math.round(G.player.v * 3.6), pos: G.state.pos };
        });
        console.log(`[shot ${T}s]`, JSON.stringify(st));
        if (st.phase !== 'racing') break;
      }
      // run to finish if not yet
      await page.evaluate(() => {
        const G = window.__game; const dt = 1 / 60; let steps = 0;
        while (G.state.phase === 'racing' && steps < 60 * 240) {
          const p = G.player;
          const steer = (0 - p.lat) * 1.3 - (p.latV || 0) * 0.38;
          G.keys.KeyD = steer > 0.25; G.keys.KeyA = steer < -0.25; G.keys.KeyW = true;
          G.keys.ShiftLeft = p.nitro > 0.25 && Math.abs(p.lat) < 2.5;
          G.stepGame(dt); steps++;
        }
        for (const k of Object.keys(G.keys)) G.keys[k] = false;
        G.renderNow(30);
      });
      await sleep(250);
      await shot('shot_finish.jpg');
    } else {
      // ---------------- quick checks with real keyboard events
      if (WANT_SHOTS) { await sleep(400); await shot('shot_ready.jpg'); }
      await clearKeys();
      await page.keyboard.press('Enter');
      await page.waitForFunction('window.__game.state.phase === "racing"', { timeout: 5000 });
      record('Enter starts race', true);

      await page.keyboard.down('KeyW');
      await page.waitForFunction('window.__game.player.v > 12', { timeout: 9000 });
      const vAfterW = await page.evaluate(() => window.__game.player.v);
      const hudSpeedAfterW = await page.evaluate(() => parseInt(document.getElementById('speed').textContent, 10) || 0);
      record('W accelerates', vAfterW > 12, `v=${vAfterW.toFixed(1)} m/s, hud=${hudSpeedAfterW} km/h`);
      record('HUD speed live', hudSpeedAfterW > 30, `hud=${hudSpeedAfterW} km/h`);
      await page.keyboard.up('KeyW');

      await page.keyboard.press('KeyR');
      await sleep(250);
      const rst = await page.evaluate(() => ({ phase: window.__game.state.phase, time: window.__game.state.time, z: window.__game.player.z }));
      record('R restarts race', rst.phase === 'racing' && rst.time < 1.2 && Math.abs(rst.z) < 30, JSON.stringify(rst));

      if (MODE === 'full') {
        // ---- reverse: S from standstill
        await fresh();
        const z0rev = await page.evaluate(() => window.__game.player.z);
        await page.keyboard.down('KeyS');
        let revOk = true;
        try {
          await page.waitForFunction(`window.__game.player.z > ${z0rev} + 0.4`, { timeout: 5000 });
        } catch (e) { revOk = false; }
        const rev = await page.evaluate(() => ({ z: window.__game.player.z, v: window.__game.player.v }));
        await page.keyboard.up('KeyS');
        record('S from standstill reverses (z increases, v<0)', revOk && rev.z > z0rev + 0.4 && rev.v < -0.1, JSON.stringify({ z0rev, ...rev }));

        // ---- steering: D moves right (+lat)
        await fresh();
        await page.keyboard.down('KeyW');
        await page.waitForFunction('window.__game.player.v > 14', { timeout: 8000 });
        const lat0 = await page.evaluate(() => window.__game.player.lat);
        await page.keyboard.down('KeyD');
        let steerOk = true;
        try {
          await page.waitForFunction(`window.__game.player.lat > ${lat0} + 0.4`, { timeout: 5000 });
        } catch (e) { steerOk = false; }
        const steerState = await page.evaluate(() => ({ lat: window.__game.player.lat, latV: window.__game.player.latV }));
        await page.keyboard.up('KeyD');
        record('D steers right (lat increases)', steerOk && steerState.lat > lat0 + 0.4, JSON.stringify({ lat0, ...steerState }));

        // ---- nitro with ShiftLeft
        await page.keyboard.down('ShiftLeft');
        let nitroOk = true;
        try {
          await page.waitForFunction('window.__game.player.nitroActive === true', { timeout: 4000 });
        } catch (e) { nitroOk = false; }
        const nitroState = await page.evaluate(() => ({ nitroActive: window.__game.player.nitroActive, nitro: window.__game.player.nitro }));
        await page.keyboard.up('ShiftLeft');
        await page.keyboard.up('KeyW');
        record('Shift activates nitro', nitroOk && nitroState.nitroActive === true, JSON.stringify(nitroState));

        // ---- handbrake: Space = handbrake, NOT nitro
        await fresh();
        await page.keyboard.down('KeyW');
        await page.waitForFunction('window.__game.player.v > 22', { timeout: 9000 });
        await page.keyboard.down('Space');
        let hbOk = true;
        try {
          await page.waitForFunction('window.__game.player.handbrake === true && window.__game.player.nitroActive === false', { timeout: 4000 });
        } catch (e) { hbOk = false; }
        const hb = await page.evaluate(() => ({ handbrake: window.__game.player.handbrake, nitroActive: window.__game.player.nitroActive }));
        record('Space is handbrake (not nitro)', hbOk && hb.handbrake === true && hb.nitroActive === false, JSON.stringify(hb));

        // ---- drift while handbrake + steer at speed
        await page.keyboard.down('KeyD');
        let driftOk = true;
        try {
          await page.waitForFunction('(window.__game.player.drift || 0) > 0.08 || Math.abs(window.__game.player.latV || 0) > 7', { timeout: 3500 });
        } catch (e) { driftOk = false; }
        const driftState = await page.evaluate(() => ({ drift: window.__game.player.drift, latV: window.__game.player.latV }));
        await page.keyboard.up('Space');
        await page.keyboard.up('KeyD');
        await page.keyboard.up('KeyW');
        record('handbrake+steer produces drift', driftOk, JSON.stringify(driftState));

        // ---- gear + rpm at speed
        await fresh();
        await page.keyboard.down('KeyW');
        let gearOk = true;
        let gearLow = null, gearHigh = null, rpmHigh = null;
        try {
          await page.waitForFunction('window.__game.player.v > 12', { timeout: 8000 });
          gearLow = await page.evaluate(() => window.__game.player.gear);
          await page.waitForFunction('window.__game.player.v > 40', { timeout: 12000 });
          const gh = await page.evaluate(() => ({ gear: window.__game.player.gear, rpm: window.__game.player.rpm }));
          gearHigh = gh.gear; rpmHigh = gh.rpm;
        } catch (e) { gearOk = false; }
        await page.keyboard.up('KeyW');
        record('gear/rpm contract (gear rises with speed)', gearOk && typeof gearLow === 'number' && typeof gearHigh === 'number' && gearHigh >= 2 && gearHigh > gearLow && typeof rpmHigh === 'number' && rpmHigh >= 0 && rpmHigh <= 1.02,
          JSON.stringify({ gearLow, gearHigh, rpmHigh }));

        // ---- HUD elements exist
        const hud = await page.evaluate(() => {
          const ids = ['pos', 'postot', 'timer', 'progtext', 'progfill', 'progdot', 'speed', 'n2ofill', 'offroad', 'best', 'minimap', 'overlay', 'ov-title', 'ov-sub', 'hint'];
          const missing = ids.filter((id) => !document.getElementById(id));
          return { missing };
        });
        record('HUD elements present', hud.missing.length === 0, hud.missing.join(',') || 'all');

        // ---- autopilot full race (with shots)
        await fresh();
        if (WANT_SHOTS) {
          await page.evaluate((t) => window.__game.renderNow(t), 1);
          await sleep(120);
          await shot('shot_00s_race.jpg');
        }
        const targets = [6, 20, 40, 60, 80, 95];
        let cur = 0;
        const raceLog = [];
        for (const T of targets) {
          await autoChunk(T - cur, true);
          cur = T;
          const st = await page.evaluate(() => {
            const G = window.__game;
            return { phase: G.state.phase, time: +(G.state.time || 0).toFixed(2), z: Math.round(G.player.z), kmh: Math.round(G.player.v * 3.6), pos: G.state.pos, lat: +(G.player.lat || 0).toFixed(2) };
          });
          raceLog.push({ T, ...st });
          if (st.phase === 'racing') {
            await page.evaluate((t) => window.__game.renderNow(t), T);
            await sleep(100);
            await shot(`shot_${String(T).padStart(2, '0')}s.jpg`);
          }
        }
        console.log('[race log]', JSON.stringify(raceLog));
        const fin = await page.evaluate(() => {
          const G = window.__game; const dt = 1 / 60; let steps = 0;
          while (G.state.phase === 'racing' && steps < 60 * 240) {
            const p = G.player;
            const steer = (0 - p.lat) * 1.3 - (p.latV || 0) * 0.38;
            G.keys.KeyD = steer > 0.25; G.keys.KeyA = steer < -0.25; G.keys.KeyW = true;
            G.keys.ShiftLeft = p.nitro > 0.25 && Math.abs(p.lat) < 2.5;
            G.stepGame(dt); steps++;
          }
          for (const k of Object.keys(G.keys)) G.keys[k] = false;
          const p = G.player;
          return {
            phase: G.state.phase, finishTime: +(G.state.finishTime || 0).toFixed(2), pos: G.state.pos, best: +(G.state.best || 0).toFixed(2),
            finite: [p.v, p.lat, p.z, p.yaw, p.nitro].every((n) => Number.isFinite(n)),
            overlay: getComputedStyle(document.getElementById('overlay')).display !== 'none',
            progress: (document.getElementById('progtext') || {}).textContent || '',
          };
        });
        await page.evaluate((t) => window.__game.renderNow(t), 30);
        await sleep(160);
        await shot('shot_finish.jpg');
        record('autopilot finishes race', fin.phase === 'finished' && fin.finishTime > 40 && fin.finishTime < 240, JSON.stringify(fin));
        record('finish overlay visible', fin.overlay === true);
        record('race state finite (no NaN)', fin.finite === true);
        finishedOk = fin.phase === 'finished';

        // ---- Enter restarts after finish
        await page.keyboard.press('Enter');
        let restartOk = true;
        try {
          await page.waitForFunction('window.__game.state.phase === "racing" && window.__game.state.time < 2', { timeout: 4000 });
        } catch (e) { restartOk = false; }
        await clearKeys();
        record('Enter restarts after finish', restartOk);
      }
    }
  } catch (err) {
    record('harness completed without exception', false, (err && err.message) || String(err));
  } finally {
    record('zero page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
    record('zero console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
    await browser.close().catch(() => {});
    srv.close();
  }
  const failed = checks.filter((c) => !c.ok);
  const summary = {
    ok: failed.length === 0, mode: MODE, finishedOk,
    passed: checks.length - failed.length, failed: failed.length,
    failedChecks: failed.map((f) => `${f.name}: ${f.detail}`),
    checks,
  };
  console.log('QA_SUMMARY ' + JSON.stringify(summary));
  process.exit(summary.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
