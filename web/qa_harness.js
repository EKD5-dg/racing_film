// QA harness for the playable game (Coast Run).
// Usage: node qa_harness.js [--mode quick|full|shots|story] [--no-shots]
//   quick : load page, zero errors, Enter starts race, W accelerates, R restarts.
//   full  : quick + reverse / handbrake / drift / nitro / steering / gear checks
//           + autopilot full race to finish + HUD liveness + finish restart + shots.
//   shots : load + autopilot race, save screenshots at fixed times into qa_out/.
//   story : load play.html?story=1 and drive the ch0 chain (chapter card -> pre-race DOM / portrait /
//           typewriter -> optional ask -> trust choice -> racing 0..1250 m -> radio 0-01 -> clean
//           autopilot arrival -> settlement batch -> post-race DOM -> ch1 chapter card), assert the
//           akina_story_v1 save + unlocked chapters, verify free-mode best keys are untouched, check
//           input routing (R/Enter in blocking DOM & manual restart) and save qa_out/story_*.jpg shots.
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
    await page.goto(`http://127.0.0.1:${port}${MODE === 'story' ? '/play.html?story=1' : '/play.html'}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(MODE === 'story' ? 'window.__ready === true && window.__story && window.__story.ready === true' : 'window.__ready === true', { timeout: 120000 });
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
    } else if (MODE === 'story') {
      // ================================================================ story mode (play.html?story=1)
      // ch0 full chain via real clicks/keyboard + window.__story test hooks; screenshots saved as story_*.jpg.
      const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
      const doClick = async (sel, label) => {
        try { await page.click(sel, { timeout: 3000 }); return true; }
        catch (e) { console.log('[click failed]', label || sel, String((e && e.message) || e).split('\n')[0]); return false; }
      };
      const domClick = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (el) { el.click(); return true; } return false; }, sel);
      // clean tracking autopilot (design §2.3): PD steer, cornerSpeedAt*1.05 target speed, straight-line nitro
      // returns the shared setup/step snippet used by the radio, arrival and ch1 choice-strip loops via page functions below.

      // baseline free-mode best keys — story mode must never write them
      const freeBefore = await page.evaluate(() => ({
        best: localStorage.getItem('akina_best_5k'),
        splits: localStorage.getItem('akina_best_5k_splits'),
      }));

      // ---- S1: story boot / chapter card visible
      const card = await page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const cc = document.getElementById('chapter-card');
        const ov = document.getElementById('overlay');
        const t = (id) => { const el = document.getElementById(id); return el ? (el.textContent || '').trim() : null; };
        const cs = cc ? getComputedStyle(cc) : null;
        const stage = document.getElementById('stage');
        return {
          ready: !!(S && S.ready === true && S.version === 1),
          cardShown: !!cc && cc.classList.contains('show') && !!cs && cs.display !== 'none' && cs.visibility !== 'hidden',
          overlayHidden: !!ov && getComputedStyle(ov).display === 'none',
          kicker: t('chapter-card-kicker'), title: t('chapter-card-title'), seg: t('chapter-card-seg'),
          goal: t('chapter-card-goal'), reveal: t('chapter-card-reveal'),
          atmo: stage ? stage.getAttribute('data-atmo') : null,
          phase: S && S.phase, chapterId: S && S.chapterId, gphase: G && G.state ? G.state.phase : null,
          startBtn: !!document.getElementById('chapter-card-start'),
        };
      });
      record('story boot: chapter card visible (序章 三号位 · 0 → 1250)',
        card.ready && card.cardShown && card.overlayHidden && card.phase === 'chapterCard' && card.chapterId === 'ch0'
        && /序章/.test(card.kicker || '') && /三号位/.test(card.title || '') && /0\s*→\s*1250/.test(card.seg || '')
        && !!(card.goal || '').trim() && card.gphase === 'ready' && card.startBtn,
        JSON.stringify(card));
      if (WANT_SHOTS) { await sleep(420); await shot('story_01_chapter_card.jpg'); }

      // ---- S2: chapter card -> pre-race DOM: typewriter, next/Enter advance, portrait
      const clickedStart = await doClick('#chapter-card-start', 'chapter-card-start');
      if (!clickedStart) await page.keyboard.press('Enter'); // spec allows #chapter-card-start click OR Enter
      await page.waitForFunction('document.getElementById("story-layer").classList.contains("show")', { timeout: 4000 }).catch(() => {});
      const line1 = '黄昏。你骑小踏板上山，替老周把封在旧库多年的红车开下去。';
      const line2 = '旧牌被机台认出来。第三格亮起。';
      const tw = await page.evaluate(() => {
        const S = window.__story;
        const el = document.getElementById('story-text');
        const cur = () => String((el && el.textContent) || '').replace(/[\s\u200b-\u200d\ufeff\u2580-\u259f|]/g, '');
        const t0 = cur(), l0 = t0.length;
        S.tick(0.15); // typewriter runs on storyClock (30 chars/s)
        const t1 = cur(), l1 = t1.length;
        const cc = document.getElementById('chapter-card'), sl = document.getElementById('story-layer');
        return {
          t0, t1, l0, l1,
          cardHidden: !cc.classList.contains('show') && getComputedStyle(cc).display === 'none',
          layerShown: sl.classList.contains('show') && getComputedStyle(sl).display !== 'none',
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
          phase: S.phase, chapterId: S.chapterId, gphase: window.__game.state.phase, time: window.__game.state.time,
        };
      });
      const clickedNext = await doClick('#story-next', 'story-next');
      if (!clickedNext) {
        // fallback when the button could not be clicked: only complete if the delay already let the line finish typing
        const done = await page.evaluate((l1) => String((document.getElementById('story-text') || '').textContent || '').replace(/[\s\u200b-\u200d\ufeff\u2580-\u259f|]/g, '').includes(l1), line1);
        if (!done) await page.keyboard.press('Enter');
      }
      const fullLine = await page.evaluate(() => {
        const el = document.getElementById('story-text');
        return { text: String((el && el.textContent) || '').replace(/[\s\u200b-\u200d\ufeff\u2580-\u259f|]/g, ''), phase: window.__story.phase };
      });
      await page.keyboard.press('Enter'); // advance to the next line — must NOT reset/start the race
      const nextLine = await page.evaluate(() => {
        const S = window.__story;
        const el = document.getElementById('story-text');
        const cur = () => String((el && el.textContent) || '').replace(/[\s\u200b-\u200d\ufeff\u2580-\u259f|]/g, '');
        const beforeTick = cur();
        S.tick(0.4);
        return {
          beforeTick, afterTick: cur(),
          phase: S.phase, gphase: window.__game.state.phase, time: window.__game.state.time,
          layerShown: document.getElementById('story-layer').classList.contains('show'),
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
        };
      });
      record('chapter card start → pre-race DOM: typewriter completes then advances; Enter does not reset race',
        tw.cardHidden && tw.layerShown && !!tw.speaker.trim() && tw.l1 > tw.l0 && tw.l1 < line1.length && line1.startsWith(tw.t1)
        && fullLine.text.includes(line1)
        && line2.startsWith(nextLine.afterTick) && nextLine.afterTick.length > 0 && nextLine.layerShown
        && nextLine.phase === 'preRace' && nextLine.gphase === 'ready' && nextLine.time === 0,
        JSON.stringify({ startMethod: clickedStart ? 'click' : 'enter', nextMethod: clickedNext ? 'click' : 'enter', tw, fullLine, nextLine }));

      const portrait = await page.evaluate(() => {
        const S = window.__story;
        const img = document.getElementById('story-portrait');
        const sp = document.getElementById('story-speaker');
        const ok = () => {
          if (!img) return false;
          const cs = getComputedStyle(img);
          const src = img.getAttribute('src') || '';
          const name = sp ? (sp.textContent || '') : '';
          return cs.display !== 'none' && cs.visibility !== 'hidden' && /portrait_laozhou\.jpg$/.test(src) && name.includes('老周');
        };
        let steps = 0;
        while (!ok() && steps < 12) { S.advance(); steps++; }
        if (ok()) S.advance(); // complete the laozhou line's typewriter for the screenshot
        const cs = img ? getComputedStyle(img) : null;
        return {
          steps, found: ok(),
          src: img ? img.getAttribute('src') : null,
          shown: !!img && !!cs && cs.display !== 'none' && cs.visibility !== 'hidden' && img.getBoundingClientRect().width > 0,
          speaker: sp ? (sp.textContent || '') : '',
          text: String((document.getElementById('story-text') || {}).textContent || '').trim(),
        };
      });
      record('laozhou portrait + dialogue line shown in pre-race DOM (portrait_laozhou.jpg)',
        portrait.found && portrait.shown && portrait.speaker.includes('老周') && /portrait_laozhou\.jpg$/.test(portrait.src || '')
        && portrait.text.includes('听得到就应一声'), JSON.stringify(portrait));
      if (WANT_SHOTS) {
        await page.waitForFunction('(() => { const i = document.getElementById("story-portrait"); return !!i && i.complete && i.naturalWidth > 0; })()', { timeout: 3000 }).catch(() => {});
        await sleep(140);
        await shot('story_02_prerace_dialogue.jpg');
      }

      // ---- S3: optional ask (asks+1, persisted immediately, button disabled) → trust choice appears
      const askBefore = await page.evaluate(() => {
        const S = window.__story;
        const st = S.getState() || {};
        const mem = st.save || st;
        const btns = [...document.querySelectorAll('#story-optional button.story-ask-btn')].map((b) => ({
          id: b.getAttribute('data-ask-id'), kind: b.getAttribute('data-kind'), disabled: !!b.disabled,
        }));
        return { asks: mem.ask ? mem.ask.asks : null, btns, hasAsk: btns.some((b) => b.kind === 'ask' && !b.disabled) };
      });
      let askClickOk = false;
      if (askBefore.hasAsk) {
        askClickOk = await doClick('#story-optional button.story-ask-btn[data-kind="ask"]', 'optional ask');
        if (!askClickOk) await domClick('#story-optional button.story-ask-btn[data-kind="ask"]');
      }
      const askFlow = await page.evaluate(() => {
        const S = window.__story;
        const st = S.getState() || {};
        const mem = st.save || st;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const askBtn = () => document.querySelector('#story-optional button.story-ask-btn[data-kind="ask"]');
        const bNow = askBtn();
        const disabledAfterClick = !!(bNow && (bNow.disabled || bNow.getAttribute('disabled') !== null));
        const asksAfterClick = mem.ask ? mem.ask.asks : null;
        const savedAsksAfterClick = raw && raw.ask ? raw.ask.asks : null;
        const visChoices = () => [...document.querySelectorAll('#story-choices button.story-choice')]
          .filter((b) => !b.disabled && b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden');
        let steps = 0;
        while (visChoices().length < 2 && steps < 250) { S.advance(); steps++; }
        if (visChoices().length >= 2) S.advance(); // complete the final laozhou question line
        const bEnd = askBtn();
        return {
          steps, disabledAfterClick,
          stillDisabled: !!(bEnd && (bEnd.disabled || bEnd.getAttribute('disabled') !== null)),
          choices: visChoices().map((b) => ({ id: b.getAttribute('data-option-id'), label: (b.textContent || '').trim() })),
          asksAfterClick, savedAsksAfterClick,
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
          text: String((document.getElementById('story-text') || {}).textContent || '').trim(),
          phase: S.phase,
        };
      });
      record('optional ask: asks 0→1, persisted immediately, button disabled, sub-dialogue returns to choices',
        askBefore.hasAsk && askClickOk && askBefore.asks === 0 && askFlow.asksAfterClick === 1 && askFlow.savedAsksAfterClick === 1
        && askFlow.disabledAfterClick && askFlow.stillDisabled,
        JSON.stringify({ askBefore, askClickOk, askFlow }));
      record('trust choice buttons visible (>=2 .story-choice)',
        askFlow.choices.length >= 2 && askFlow.choices.every((c) => !!c.id) && askFlow.text.includes('发卡弯入口前') && askFlow.phase === 'preRace',
        JSON.stringify({ choices: askFlow.choices, text: askFlow.text, phase: askFlow.phase }));
      if (WANT_SHOTS) { await sleep(120); await shot('story_03_choice.jpg'); }

      // ---- S4: pick trust option A → response lines + afterChoice → racing on segment 0 → 1250
      let chooseMethod = 'click';
      const optA = askFlow.choices.find((c) => c.id === 'A') || null;
      if (optA) {
        const ok = await doClick('#story-choices button.story-choice[data-option-id="A"]', 'trust option A');
        if (!ok) { await page.keyboard.press('Digit1'); chooseMethod = 'key1'; }
      } else { await page.keyboard.press('Digit1'); chooseMethod = 'key1'; }
      const raceStart = await page.evaluate((method) => {
        const S = window.__story, G = window.__game;
        let steps = 0;
        while (G.state.phase !== 'racing' && steps < 300) {
          S.advance();
          if (steps % 4 === 3) S.tick(1 / 60);
          steps++;
        }
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(true); // hold physics while we read DOM / take the shot
        const rt = G.getStoryRuntime ? G.getStoryRuntime() : null;
        const seg = G.getSegment ? G.getSegment() : (rt && rt.segment);
        G.renderNow(30);
        const goal = document.getElementById('story-goal');
        const layer = document.getElementById('story-layer');
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        return {
          chooseMethod: method, steps, phase: G.state.phase, time: +G.state.time.toFixed(3),
          enginePhase: S.phase, chapterId: S.chapterId,
          segment: seg, rtSeg: rt && rt.segment, storyMode: rt && rt.mode,
          goalShown: !!goal && goal.classList.contains('show') && getComputedStyle(goal).display !== 'none',
          goalText: goal ? (goal.textContent || '').trim() : '',
          layerShown: layer.classList.contains('show'),
          progtext: (document.getElementById('progtext') || {}).textContent || '',
          saved: raw ? { trust: raw.trust, chapter: raw.chapter, unlocked: raw.unlocked, ask: raw.ask } : null,
        };
      }, chooseMethod);
      const rsSeg = raceStart.rtSeg || raceStart.segment || {};
      record('trust choice A starts race: phase racing, segment 0→1250, goal shows 1250, trust 师承 persisted',
        raceStart.phase === 'racing' && raceStart.enginePhase === 'racing'
        && rsSeg.active === true && rsSeg.startS === 0 && rsSeg.endS === 1250
        && raceStart.goalShown && /1250/.test(raceStart.goalText) && !raceStart.layerShown
        && raceStart.saved && raceStart.saved.trust === '师承' && raceStart.saved.chapter === 'ch0'
        && raceStart.saved.unlocked && Array.isArray(raceStart.saved.unlocked.chapters) && raceStart.saved.unlocked.chapters.includes('ch0')
        && raceStart.saved.ask && raceStart.saved.ask.asks === 1
        && /\/\s*1250\s*M/.test(raceStart.progtext),
        JSON.stringify(raceStart));
      if (WANT_SHOTS) { await sleep(120); await shot('story_04_race_start.jpg'); }

      // ---- S5: 2.5 s synchronous clean-autopilot stepping → radio bar shows 0-01
      const radio = await page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const dt = 1 / 60, keys = G.keys;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(false);
        for (const k of Object.keys(keys)) keys[k] = false;
        for (let i = 0; i < 150; i++) {
          const p = G.player;
          const lat = p.lat, latV = p.latV || 0;
          const steer = (0 - lat) * 1.5 - latV * 0.45;
          keys.KeyD = steer > 0.25;
          keys.KeyA = steer < -0.25;
          const targetV = G.cornerSpeedAt(p.z) * 1.05;
          keys.KeyW = p.v < targetV;
          keys.KeyS = p.v >= targetV;
          const k1 = Math.abs(G.roadCurv(p.z)), k2 = Math.abs(G.roadCurv(p.z - 20));
          keys.ShiftLeft = k1 < 0.0028 && k2 < 0.0035 && Math.abs(lat) < 2.4 && p.nitro > 0.1;
          G.stepGame(dt);
        }
        for (const k of Object.keys(keys)) keys[k] = false;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(true);
        G.renderNow(30);
        const rb = document.getElementById('radio-bar');
        const cs = rb ? getComputedStyle(rb) : null;
        const q = S.getRadioQueue ? (S.getRadioQueue() || {}) : {};
        const log = S.getRadioLog ? S.getRadioLog() : null;
        const ids = [];
        const push = (x) => { if (x == null) return; ids.push(typeof x === 'string' ? x : (x.id || x.entryId || x.key || '')); };
        if (Array.isArray(q.played)) q.played.forEach(push);
        if (Array.isArray(log)) log.forEach(push);
        return {
          time: +G.state.time.toFixed(2), z: +G.player.z.toFixed(1), v: +(G.player.v || 0).toFixed(1), railHit: G.state.railHit,
          // .show is the contract signal; opacity/visibility are CSS-transitioned (start at 0 in the same task)
          barShown: !!rb && rb.classList.contains('show') && !!cs && cs.display !== 'none',
          speaker: (document.getElementById('radio-speaker') || {}).textContent || '',
          text: (document.getElementById('radio-text') || {}).textContent || '',
          ids: Array.from(new Set(ids.filter(Boolean))), playedCount: q.playedCount, enginePhase: S.phase,
        };
      });
      const radio001 = '小子，走。脚上收着点，我在山脚等你把车交回来。';
      record('radio bar: 0-01 single channel at 2.5 s (老周 verbatim)',
        radio.barShown && radio.speaker.includes('老周') && norm(radio.text).includes(radio001)
        && radio.ids.includes('0-01') && (radio.playedCount == null || radio.playedCount >= 1),
        JSON.stringify(radio));
      if (WANT_SHOTS) { await sleep(260); await shot('story_05_radio.jpg'); }

      // ---- S6: clean autopilot to 1250 m arrival (synchronous stepGame, 120 s sim cap)
      const arrival = await page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const dt = 1 / 60, keys = G.keys;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(false);
        for (const k of Object.keys(keys)) keys[k] = false;
        let steps = 0;
        const maxSteps = 60 * 120;
        for (; steps < maxSteps; steps++) {
          const p = G.player;
          const lat = p.lat, latV = p.latV || 0;
          const steer = (0 - lat) * 1.5 - latV * 0.45;
          keys.KeyD = steer > 0.25;
          keys.KeyA = steer < -0.25;
          const targetV = G.cornerSpeedAt(p.z) * 1.05;
          keys.KeyW = p.v < targetV;
          keys.KeyS = p.v >= targetV;
          const k1 = Math.abs(G.roadCurv(p.z)), k2 = Math.abs(G.roadCurv(p.z - 20));
          keys.ShiftLeft = k1 < 0.0028 && k2 < 0.0035 && Math.abs(lat) < 2.4 && p.nitro > 0.1;
          G.stepGame(dt);
          const rt = G.getStoryRuntime ? G.getStoryRuntime() : null;
          if ((rt && rt.chapterEnded) || G.state.phase === 'finished') break;
        }
        for (const k of Object.keys(keys)) keys[k] = false;
        const rt = G.getStoryRuntime ? G.getStoryRuntime() : {};
        const run = S.getRun ? (S.getRun() || {}) : {};
        const st = S.getState ? (S.getState() || {}) : {};
        const saveMem = st.save || st;
        G.renderNow(30);
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const vc = document.getElementById('story-void-card');
        const q = S.getRadioQueue ? (S.getRadioQueue() || {}) : {};
        const log = S.getRadioLog ? S.getRadioLog() : null;
        const ids = [];
        const push = (x) => { if (x == null) return; ids.push(typeof x === 'string' ? x : (x.id || x.entryId || x.key || '')); };
        if (Array.isArray(q.played)) q.played.forEach(push);
        if (Array.isArray(log)) log.forEach(push);
        return {
          steps, simTime: +(steps * dt).toFixed(2),
          z: +G.player.z.toFixed(2), time: +G.state.time.toFixed(2), splits: G.state.splits.map((x) => +x.toFixed(2)),
          railHit: G.state.railHit, gphase: G.state.phase,
          chapterEnded: !!rt.chapterEnded, paused: !!rt.paused, rtSeg: rt.segment,
          enginePhase: S.phase, chapterId: S.chapterId,
          voidShown: !!vc && vc.classList.contains('show'),
          run: { railHit: run.railHit, scrapes: run.scrapes, scrapeSec: run.scrapeSec, nitroUsed: run.nitroUsed, kaiReveal: run.kaiReveal, storyClock: run.storyClock },
          memKai: saveMem.kai, memAsk: saveMem.ask, memTrust: saveMem.trust, memChapter: saveMem.chapter,
          savedAttempts0: raw && raw.ledger ? raw.ledger.attempts[0] : null,
          savedRailHits: raw && raw.ledger ? raw.ledger.railHits : null,
          progtext: (document.getElementById('progtext') || {}).textContent || '',
          timer: (document.getElementById('timer') || {}).textContent || '',
          radioIds: Array.from(new Set(ids.filter(Boolean))),
        };
      });
      record('clean autopilot reaches 1250 m: arrival priority, splits[0]>0, railHit<4, time<=90, no void',
        arrival.chapterEnded && arrival.z <= -1250 && arrival.splits[0] > 0 && arrival.railHit < 4 && arrival.time <= 90
        && !arrival.voidShown && arrival.savedAttempts0 === 0 && arrival.enginePhase === 'settlement'
        && (arrival.gphase === 'racing' || arrival.gphase === 'finished'),
        JSON.stringify(arrival));
      record('short chapter HUD keeps the 1250 range after arrival (no 00:00:00 / 5000)',
        /\/\s*1250\s*M/.test(arrival.progtext) && !!arrival.timer && arrival.timer !== '00:00:00',
        JSON.stringify({ progtext: arrival.progtext, timer: arrival.timer }));
      if (WANT_SHOTS) { await sleep(260); await shot('story_06_race_arrival.jpg'); }

      // ---- S7: settlement batch must ignore R/Enter, then plays 0-14 + matched 0-15/16/17 + 0-18/0-18S + 0-19
      const settleT0 = arrival.time;
      await page.keyboard.press('KeyR');
      await page.keyboard.press('Enter');
      await sleep(90);
      const routeSettle = await page.evaluate((t0) => {
        const G = window.__game, S = window.__story;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        return {
          time: +G.state.time.toFixed(2), dt: +(G.state.time - t0).toFixed(3), gphase: G.state.phase,
          chapterEnded: !!(G.getStoryRuntime && G.getStoryRuntime().chapterEnded),
          enginePhase: S.phase, z: +G.player.z.toFixed(1),
          attempts0: raw && raw.ledger ? raw.ledger.attempts[0] : null,
        };
      }, settleT0);
      record('settlement batch ignores R / Enter (no restart, timer frozen)',
        Math.abs(routeSettle.dt) < 0.05 && routeSettle.chapterEnded && routeSettle.attempts0 === 0
        && Math.abs(routeSettle.z - arrival.z) < 0.5 && (routeSettle.enginePhase === 'settlement' || routeSettle.enginePhase === 'postRace'),
        JSON.stringify(routeSettle));

      const settle = await page.evaluate(() => {
        const S = window.__story;
        const layer = document.getElementById('story-layer');
        let ticks = 0;
        for (; ticks < 1500; ticks++) {
          if (layer.classList.contains('show')) break;
          S.tick(1 / 60);
        }
        const q = S.getRadioQueue ? (S.getRadioQueue() || {}) : {};
        const log = S.getRadioLog ? S.getRadioLog() : null;
        const ids = [];
        const push = (x) => { if (x == null) return; ids.push(typeof x === 'string' ? x : (x.id || x.entryId || x.key || '')); };
        if (Array.isArray(q.played)) q.played.forEach(push);
        if (Array.isArray(log)) log.forEach(push);
        return {
          ticks, storyClock: +(ticks / 60).toFixed(2),
          layerShown: layer.classList.contains('show') && getComputedStyle(layer).display !== 'none',
          phase: S.phase, chapterId: S.chapterId, sceneId: S.sceneId,
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
          text: String((document.getElementById('story-text') || {}).textContent || '').trim(),
          ids: Array.from(new Set(ids.filter(Boolean))), playedCount: q.playedCount,
          voidShown: document.getElementById('story-void-card').classList.contains('show'),
        };
      });
      const runNitro = !!(arrival.run && arrival.run.nitroUsed);
      const runScrapes = (arrival.run && arrival.run.scrapes) || 0;
      const railN = arrival.railHit;
      const expectMain = railN === 0 ? (runNitro ? '0-16' : '0-15') : '0-17';
      const settleNeed = ['0-14', '0-19', expectMain];
      if (runNitro) settleNeed.push('0-18');
      if (runScrapes > 0) settleNeed.push('0-18S');
      const settleMissing = settleNeed.filter((id) => !settle.ids.includes(id));
      const settleForbidden = [];
      if (railN === 0 && settle.ids.includes('0-17')) settleForbidden.push('0-17');
      if (!runNitro && settle.ids.includes('0-18')) settleForbidden.push('0-18');
      if (railN === 0 && !runNitro && settle.ids.includes('0-16')) settleForbidden.push('0-16');
      if (railN === 0 && runNitro && settle.ids.includes('0-15')) settleForbidden.push('0-15');
      record('settlement batch radio (0-14 + matched 0-15/16/17 + 0-18/0-18S + 0-19) then post-race DOM opens',
        settle.layerShown && settle.phase === 'postRace' && !settle.voidShown && settleMissing.length === 0 && settleForbidden.length === 0,
        JSON.stringify({ railHit: railN, nitroUsed: runNitro, scrapes: runScrapes, need: settleNeed, missing: settleMissing, forbidden: settleForbidden, settle }));

      // ---- S8: post-race DOM branch (0-W1/W2/W3 win line + 0-Coda) → close → chapter commit → ch1 card
      const postNeedle = '小子，别松劲。钥匙还没到我手里。';
      let postFound = false;
      for (let i = 0; i < 16 && !postFound; i++) {
        const t = norm(await page.evaluate(() => String((document.getElementById('story-text') || {}).textContent || '')));
        if (t.includes(postNeedle)) { postFound = true; break; }
        await page.evaluate(() => { window.__story.advance(); });
      }
      const postNow = await page.evaluate(() => {
        const S = window.__story;
        return {
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
          text: String((document.getElementById('story-text') || {}).textContent || '').trim(),
          phase: S.phase, sceneId: S.sceneId,
          layerShown: document.getElementById('story-layer').classList.contains('show'),
          portrait: (document.getElementById('story-portrait') || {}).getAttribute('src'),
        };
      });
      record('post-race branch DOM shows win line (小子，别松劲。钥匙还没到我手里。)',
        postFound && postNow.phase === 'postRace' && postNow.layerShown && postNow.text.includes(postNeedle) && postNow.speaker.includes('老周'),
        JSON.stringify({ postFound, postNow }));
      if (WANT_SHOTS) { await sleep(140); await shot('story_07_postrace.jpg'); }

      const commit = await page.evaluate(() => {
        const S = window.__story;
        const cc = document.getElementById('chapter-card');
        const layer = document.getElementById('story-layer');
        let steps = 0;
        for (; steps < 600; steps++) {
          if (cc.classList.contains('show')) break;
          if (layer.classList.contains('show')) S.advance();
          else S.tick(1 / 60);
        }
        let save = null; try { save = S.getSave(); } catch (e) {}
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const t = (id) => { const el = document.getElementById(id); return el ? (el.textContent || '').trim() : ''; };
        return {
          steps,
          cardShown: cc.classList.contains('show') && getComputedStyle(cc).display !== 'none',
          layerShown: layer.classList.contains('show'),
          kicker: t('chapter-card-kicker'), title: t('chapter-card-title'), seg: t('chapter-card-seg'), goal: t('chapter-card-goal'),
          phase: S.phase, chapterId: S.chapterId,
          save, raw,
        };
      });
      const rawSave = commit.raw || {};
      const unlockedCh = rawSave.unlocked && Array.isArray(rawSave.unlocked.chapters) ? rawSave.unlocked.chapters : [];
      const ledger = rawSave.ledger || {};
      record('post-race close commits ch0 → ch1 card (save: chapter ch1, unlocked ch0+ch1, trust 师承, ledger sampled, asks 1, attempts[0] 0)',
        commit.cardShown && !commit.layerShown && commit.phase === 'chapterCard' && commit.chapterId === 'ch1'
        && /蓝色幽灵/.test(commit.title + commit.kicker) && /880/.test(commit.seg) && /2500/.test(commit.seg)
        && rawSave.chapter === 'ch1' && unlockedCh.includes('ch0') && unlockedCh.includes('ch1')
        && rawSave.trust === '师承' && ledger.railHits === arrival.railHit
        && Array.isArray(ledger.perChapter) && ledger.perChapter[0] === arrival.railHit
        && rawSave.ask && rawSave.ask.asks === 1
        && Array.isArray(ledger.attempts) && ledger.attempts[0] === 0
        && (arrival.railHit !== 0 || !Array.isArray(ledger.cleanChapters) || ledger.cleanChapters.includes('ch0')),
        JSON.stringify({ commit: { ...commit, save: undefined }, checks: { railHit: arrival.railHit, unlockedCh, ledger: { railHits: ledger.railHits, perChapter: ledger.perChapter, attempts: ledger.attempts, cleanChapters: ledger.cleanChapters, nitro: ledger.nitro }, trust: rawSave.trust, ask: rawSave.ask, chapter: rawSave.chapter } }));
      if (WANT_SHOTS) { await sleep(150); await shot('story_08_ch1_card.jpg'); }
      finishedOk = !!(commit.cardShown && commit.phase === 'chapterCard');

      // ---- S9: free-mode best data untouched + story test facade / hooks complete
      const freeAfter = await page.evaluate(() => {
        const G = window.__game, S = window.__story;
        const facade = G.story && typeof G.story === 'object' ? G.story : null;
        const facadeReq = ['chapter', 'snapshot', 'radioQueue', 'tick', 'restartChapter', 'jumpToChapter'];
        const hookReq = ['ready', 'version', 'boot', 'advance', 'choose', 'ask', 'tick', 'startChapter', 'restartChapter', 'clearSave',
          'getSave', 'getEpitaph', 'getState', 'getRun', 'getRadioQueue', 'getRadioLog', 'getDom'];
        return {
          best: localStorage.getItem('akina_best_5k'), splits: localStorage.getItem('akina_best_5k_splits'),
          facadeMissing: facade ? facadeReq.filter((k) => !(k in facade)) : facadeReq,
          hooksMissing: hookReq.filter((k) => !(k in S)),
          gettersMissing: ['phase', 'chapterId', 'sceneId'].filter((k) => !(k in S)),
        };
      });
      record('free-mode localStorage akina_best_5k / akina_best_5k_splits untouched by story mode',
        freeAfter.best === freeBefore.best && freeAfter.splits === freeBefore.splits,
        JSON.stringify({ before: freeBefore, after: { best: freeAfter.best, splits: freeAfter.splits } }));
      record('window.__game.story facade + window.__story hooks present',
        freeAfter.facadeMissing.length === 0 && freeAfter.hooksMissing.length === 0 && freeAfter.gettersMissing.length === 0,
        JSON.stringify({ facadeMissing: freeAfter.facadeMissing, hooksMissing: freeAfter.hooksMissing, gettersMissing: freeAfter.gettersMissing }));

      // ---- S10: input routing on the ch1 chapter card (blocking DOM ignores R; state.time/phase unchanged)
      const cardBeforeR = await page.evaluate(() => {
        const G = window.__game;
        return { gphase: G.state.phase, time: G.state.time, z: G.player.z };
      });
      await page.keyboard.press('KeyR');
      await sleep(120);
      const cardR = await page.evaluate(() => {
        const G = window.__game, S = window.__story;
        return {
          gphase: G.state.phase, time: G.state.time, z: G.player.z, enginePhase: S.phase, chapter: S.getSave().chapter,
          cardShown: document.getElementById('chapter-card').classList.contains('show'),
        };
      });
      record('blocking chapter card ignores R (state.time/phase unchanged, no resetRace)',
        cardR.gphase === cardBeforeR.gphase && cardR.time === cardBeforeR.time && cardR.z === cardBeforeR.z
        && cardR.chapter === 'ch1' && cardR.enginePhase === 'chapterCard' && cardR.cardShown,
        JSON.stringify({ before: cardBeforeR, after: cardR }));

      // ---- S11: ch1 pre-race → racing → R = manual restart (attempts[1]+1, lastVoid=manual, no void card, back to pre-race)
      const clickedCh1Start = await doClick('#chapter-card-start', 'ch1 chapter-card-start');
      if (!clickedCh1Start) await page.keyboard.press('Enter');
      await page.waitForFunction('document.getElementById("story-layer").classList.contains("show")', { timeout: 4000 }).catch(() => {});
      const toRacing = () => page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const layer = document.getElementById('story-layer');
        const visChoices = () => [...document.querySelectorAll('#story-choices button.story-choice')]
          .filter((b) => !b.disabled && b.getClientRects().length > 0);
        const racing = () => S.phase === 'racing' && G.state.phase === 'racing' && !layer.classList.contains('show');
        let steps = 0, chosen = 0, lastId = null, same = 0;
        for (; steps < 900 && !racing(); steps++) {
          const btns = visChoices();
          if (btns.length) {
            const id = btns[0].getAttribute('data-option-id');
            if (id === lastId) same++; else { same = 0; lastId = id; }
            if (same >= 2) btns[0].click(); else S.choose(id);
            chosen++;
            if (chosen > 12) break;
            continue;
          }
          S.advance();
          if (steps % 4 === 3) S.tick(1 / 60);
        }
        return {
          steps, chosen, phase: G.state.phase, enginePhase: S.phase, scene: S.sceneId,
          rt: G.getStoryRuntime ? G.getStoryRuntime() : null,
          speaker: (document.getElementById('story-speaker') || {}).textContent || '',
          text: String((document.getElementById('story-text') || {}).textContent || '').trim(),
          layerShown: layer.classList.contains('show'),
        };
      });
      const ch1Race = await toRacing();
      record('ch1 chapter card → pre-race DOM → racing on segment 880→2500',
        ch1Race.phase === 'racing' && ch1Race.enginePhase === 'racing' && ch1Race.rt && ch1Race.rt.segment
        && ch1Race.rt.segment.active === true && ch1Race.rt.segment.startS === 880 && ch1Race.rt.segment.endS === 2500,
        JSON.stringify(ch1Race));
      await page.keyboard.press('KeyR');
      await sleep(240);
      const manual = await page.evaluate(() => {
        const S = window.__story, G = window.__game;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const st = S.getState() || {};
        const saveMem = st.save || st;
        const vc = document.getElementById('story-void-card');
        return {
          enginePhase: S.phase, gphase: G.state.phase, layerShown: document.getElementById('story-layer').classList.contains('show'),
          voidShown: !!vc && vc.classList.contains('show'),
          attempts1: raw && raw.ledger ? raw.ledger.attempts[1] : null,
          lastVoid1: raw && raw.ledger ? raw.ledger.lastVoid[1] : null,
          lastVoidAt1: raw && raw.ledger ? raw.ledger.lastVoidAt[1] : null,
          chapter: raw && raw.chapter, trust: raw && raw.trust,
          kfaceSaved: raw && raw.kai ? raw.kai.k_face : null,
          kfaceMem: saveMem.kai ? saveMem.kai.k_face : null,
          railHits: raw && raw.ledger ? raw.ledger.railHits : null,
          scene: S.sceneId, speaker: (document.getElementById('story-speaker') || {}).textContent || '',
        };
      });
      record('racing R = manual restart (ch1): attempts[1]=1, lastVoid[1]=manual, no void card, k_face stays 未定, back to pre-race',
        manual.enginePhase === 'preRace' && manual.layerShown && !manual.voidShown
        && manual.attempts1 === 1 && manual.lastVoid1 === 'manual' && typeof manual.lastVoidAt1 === 'number'
        && manual.chapter === 'ch1' && manual.trust === '师承'
        && manual.kfaceMem === '未定' && manual.kfaceSaved === '未定' && manual.railHits === arrival.railHit,
        JSON.stringify(manual));

      // ---- S12: ch1 970 m in-race choice strip — key passthrough (W/A/S/D/Shift/Space), Digit1 resolves 坦白
      const autopilotToStrip = () => page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const dt = 1 / 60, keys = G.keys;
        const strip = document.getElementById('choice-strip');
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(false);
        for (const k of Object.keys(keys)) keys[k] = false;
        let steps = 0, shown = false;
        for (; steps < 60 * 20; steps++) {
          const p = G.player;
          const lat = p.lat, latV = p.latV || 0;
          const steer = (0 - lat) * 1.5 - latV * 0.45;
          keys.KeyD = steer > 0.25;
          keys.KeyA = steer < -0.25;
          const targetV = G.cornerSpeedAt(p.z) * 1.05;
          keys.KeyW = p.v < targetV;
          keys.KeyS = p.v >= targetV;
          const k1 = Math.abs(G.roadCurv(p.z)), k2 = Math.abs(G.roadCurv(p.z - 20));
          keys.ShiftLeft = k1 < 0.0028 && k2 < 0.0035 && Math.abs(lat) < 2.4 && p.nitro > 0.1;
          G.stepGame(dt);
          if (strip.classList.contains('show')) { shown = true; break; }
          if (G.state.time > 25 || G.state.railHit >= 5) break;
        }
        for (const k of Object.keys(keys)) keys[k] = false;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(true);
        const buttons = [...document.querySelectorAll('#choice-buttons button.choice-btn')].map((b) => ({ v: b.getAttribute('data-choice-value'), label: (b.textContent || '').trim() }));
        return {
          steps, shown, roadLen: G.roadLen ? +G.roadLen(G.player.z).toFixed(1) : null,
          time: +G.state.time.toFixed(2), railHit: G.state.railHit,
          question: (document.getElementById('choice-question') || {}).textContent || '', buttons,
          enginePhase: S.phase, scene: S.sceneId,
          stripShown: strip.classList.contains('show') && getComputedStyle(strip).display !== 'none',
          voidShown: document.getElementById('story-void-card').classList.contains('show'),
        };
      });
      const ch1Race2 = await toRacing();
      const strip1 = await autopilotToStrip();
      record('ch1 970 m non-blocking choice strip appears with 3 options',
        ch1Race2.phase === 'racing' && strip1.stripShown && strip1.roadLen >= 965
        && strip1.question.includes('你替谁开这台车') && strip1.buttons.length === 3 && !strip1.voidShown,
        JSON.stringify({ ch1Race2, strip1 }));
      const keyPass = {};
      if (strip1.stripShown) {
        for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space']) {
          await page.keyboard.down(k);
          await sleep(20);
          keyPass[k] = await page.evaluate((kk) => !!window.__game.keys[kk], k);
          await page.keyboard.up(k);
          await sleep(10);
        }
      }
      record('choice strip does not swallow W/A/S/D/Shift/Space',
        strip1.stripShown && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space'].every((k) => keyPass[k] === true),
        JSON.stringify({ stripShown: strip1.stripShown, keyPass }));
      await page.keyboard.press('Digit1');
      await sleep(100);
      const picked = await page.evaluate(() => {
        const S = window.__story;
        const st = S.getState() || {};
        const saveMem = st.save || st;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const strip = document.getElementById('choice-strip');
        return {
          stripShown: strip.classList.contains('show'),
          kface: saveMem.kai ? saveMem.kai.k_face : null,
          kfaceSaved: raw && raw.kai ? raw.kai.k_face : null,
          enginePhase: S.phase,
        };
      });
      record('Digit1 resolves in-race choice (坦白) and hides the strip (not yet persisted)',
        strip1.stripShown && !picked.stripShown && picked.kface === '坦白' && picked.kfaceSaved === '未定',
        JSON.stringify(picked));

      // ---- S13: timeout path — R again, reach 970 m, let 4 s expire → 未答 (never 嘴硬/装聋)
      await page.keyboard.press('KeyR');
      await sleep(240);
      const manual2 = await page.evaluate(() => {
        const S = window.__story;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const st = S.getState() || {};
        const saveMem = st.save || st;
        return {
          enginePhase: S.phase, attempts1: raw && raw.ledger ? raw.ledger.attempts[1] : null,
          lastVoid1: raw && raw.ledger ? raw.ledger.lastVoid[1] : null,
          kfaceMem: saveMem.kai ? saveMem.kai.k_face : null,
          layerShown: document.getElementById('story-layer').classList.contains('show'),
        };
      });
      const ch1Race3 = await toRacing();
      const strip2 = await autopilotToStrip();
      const timeout = await page.evaluate(() => {
        const S = window.__story;
        const strip = document.getElementById('choice-strip');
        const shownBefore = strip.classList.contains('show');
        for (let i = 0; i < 270; i++) S.tick(1 / 60); // 4.5 s storyClock → 4 s timeout
        const st = S.getState() || {};
        const saveMem = st.save || st;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        return {
          shownBefore, stripShown: strip.classList.contains('show'),
          kface: saveMem.kai ? saveMem.kai.k_face : null,
          kfaceSaved: raw && raw.kai ? raw.kai.k_face : null,
          lanMem: saveMem.lan ? saveMem.lan.lan_reply : null,
          lanSaved: raw && raw.lan ? raw.lan.lan_reply : null,
          enginePhase: S.phase,
        };
      });
      record('4 s choice timeout writes 未答 (does not write 嘴硬/装聋)',
        manual2.enginePhase === 'preRace' && manual2.attempts1 === 2 && manual2.lastVoid1 === 'manual'
        && ch1Race3.phase === 'racing' && strip2.stripShown && timeout.shownBefore && !timeout.stripShown
        && timeout.kface === '未答' && timeout.kfaceSaved === '未定'
        && timeout.lanSaved !== '装聋' && timeout.lanMem !== '装聋',
        JSON.stringify({ manual2, ch1Race3, strip2, timeout }));

      // ---- S14: postRace optional ask persists only ask.asks; chapter-end state stays uncommitted until DOM close
      const postAsk = await page.evaluate(() => {
        const S = window.__story, G = window.__game;
        const dt = 1 / 60, keys = G.keys;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(false);
        for (const k of Object.keys(keys)) keys[k] = false;
        G.state.railHit = Math.max(Number(G.state.railHit) || 0, 2); // make the finish-frame ledger sample observable
        let steps = 0;
        for (; steps < 60 * 120; steps++) {
          const p = G.player;
          const lat = p.lat, latV = p.latV || 0;
          const steer = (0 - lat) * 1.5 - latV * 0.45;
          keys.KeyD = steer > 0.25;
          keys.KeyA = steer < -0.25;
          const targetV = G.cornerSpeedAt(p.z) * 1.05;
          keys.KeyW = p.v < targetV;
          keys.KeyS = p.v >= targetV;
          const k1 = Math.abs(G.roadCurv(p.z)), k2 = Math.abs(G.roadCurv(p.z - 20));
          keys.ShiftLeft = k1 < 0.0028 && k2 < 0.0035 && Math.abs(lat) < 2.4 && p.nitro > 0.1;
          G.stepGame(dt);
          const rt = G.getStoryRuntime ? G.getStoryRuntime() : null;
          if ((rt && rt.chapterEnded) || G.state.phase === 'finished') break;
        }
        for (const k of Object.keys(keys)) keys[k] = false;
        if (typeof G.setStoryPaused === 'function') G.setStoryPaused(true);
        const layer = document.getElementById('story-layer');
        let ticks = 0;
        for (; ticks < 2400; ticks++) {
          if (layer.classList.contains('show')) break;
          S.tick(1 / 60);
        }
        const readRaw = () => { try { return JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) { return null; } };
        const pick = (r) => r ? {
          chapter: r.chapter,
          kface: r.kai && r.kai.k_face,
          beatKai: r.kai && r.kai.beat_kai,
          railHits: r.ledger && r.ledger.railHits,
          asks: r.ask && r.ask.asks,
        } : null;
        const before = pick(readRaw());
        const memBefore = pick(S.getSave());
        const btn = document.querySelector('#story-optional button.story-ask-btn[data-ask-id="ask_kai_time"]');
        const hadBtn = !!btn;
        if (btn) btn.click();
        const after = pick(readRaw());
        const memAfter = pick(S.getSave());
        return { steps, ticks, gphase: G.state.phase, enginePhase: S.phase, scene: S.sceneId, layerShown: layer.classList.contains('show'), hadBtn, before, memBefore, after, memAfter };
      });
      record('postRace optional ask persists only ask.asks (k_face/beat_kai/ledger stay uncommitted)',
        postAsk.enginePhase === 'postRace' && postAsk.layerShown && postAsk.hadBtn
        && !!postAsk.before && !!postAsk.after && !!postAsk.memBefore
        && postAsk.memBefore.railHits >= 2 && postAsk.memBefore.beatKai !== null
        && postAsk.after.kface === postAsk.before.kface
        && postAsk.after.beatKai === postAsk.before.beatKai
        && postAsk.after.railHits === postAsk.before.railHits
        && postAsk.after.chapter === 'ch1'
        && postAsk.after.asks === (Number(postAsk.before.asks) || 0) + 1,
        JSON.stringify(postAsk));

      // reload while the post-race DOM is still open: this run must be discarded, asks must remain
      await page.reload({ waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction('window.__story && window.__story.ready === true', { timeout: 60000 });
      const postAskReload = await page.evaluate(() => {
        const S = window.__story;
        let raw = null; try { raw = JSON.parse(localStorage.getItem('akina_story_v1') || 'null'); } catch (e) {}
        const save = S.getSave();
        return {
          phase: S.phase, chapter: S.chapterId,
          raw: raw ? { chapter: raw.chapter, kface: raw.kai && raw.kai.k_face, beatKai: raw.kai && raw.kai.beat_kai, railHits: raw.ledger && raw.ledger.railHits, asks: raw.ask && raw.ask.asks } : null,
          mem: { kface: save.kai && save.kai.k_face, beatKai: save.kai && save.kai.beat_kai, railHits: save.ledger && save.ledger.railHits, asks: save.ask && save.ask.asks },
        };
      });
      record('reload during postRace optional ask: run discarded (k_face/beat_kai/ledger unchanged, asks kept)',
        !!postAskReload.raw && postAskReload.raw.chapter === 'ch1'
        && postAskReload.raw.kface === '未定' && postAskReload.raw.beatKai === null
        && postAskReload.raw.railHits === (postAsk.before && postAsk.before.railHits)
        && postAskReload.raw.asks === (postAsk.after && postAsk.after.asks)
        && postAskReload.mem.kface === '未定' && postAskReload.mem.beatKai === null
        && postAskReload.mem.railHits === postAskReload.raw.railHits,
        JSON.stringify(postAskReload));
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
