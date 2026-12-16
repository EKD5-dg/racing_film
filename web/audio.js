// audio.js — procedural WebAudio soundscape for Coast Run (engine, tyres, wind, ambience, cues).
// Zero external assets. A fixed graph is built once on the first user gesture and never rebuilt
// per frame; transient one-shots are short-lived nodes that stop and disconnect themselves.
// Every public entry point is exception-safe: headless browsers or machines without an audio
// device simply stay silent without breaking the game loop.

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const clampN = (v, a, b) => (v < a ? a : (v > b ? b : v));
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const ROAD_RANGE = 1920;
const MASTER_LEVEL = 0.35;

// Seamless looping noise buffer: deterministic LCG (no Math.random), circular crossfade at the ends.
function makeNoiseBuffer(ctx, seconds, brown, seed) {
  const sr = ctx.sampleRate || 44100;
  const n = Math.max(64, Math.floor(sr * seconds));
  const fade = Math.min(n >> 2, Math.floor(sr * 0.08));
  const raw = new Float32Array(n + fade);
  const rnd = mulberry32(seed);
  let last = 0;
  for (let i = 0; i < n + fade; i++) {
    const w = rnd() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      const v = last * 3.4;
      raw[i] = v > 1 ? 1 : (v < -1 ? -1 : v);
    } else raw[i] = w * 0.9;
  }
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = raw[i];
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    d[i] = raw[i] * a + raw[n + i] * (1 - a);
  }
  return buf;
}

export function createAudioSystem() {
  let A = null;                 // built graph/state, null until unlocked (or when audio is unavailable)
  let muted = false;
  let lastError = null;
  let attempts = 0;
  let clock = 0;                // update-side clock (s) for cooldowns; never read by gameplay
  let recentPops = [];

  const counters = {
    start: 0, finish: 0, best: 0, cue: 0, over: 0, under: 0,
    shift: 0, blip: 0, backfire: 0, pops: 0, whoosh: 0, thud: 0, hitsIgnored: 0,
    reverseBeep: 0, errors: 0,
  };
  // Live target values computed each update (plain numbers, safe to inspect even when audio is null).
  const layers = {
    engine: 0, engineFreq: 0, engineCutoff: 0, enginePeak: 0, shiftHold: 0,
    tire: 0, tireFreq: 0, handbrakeScrape: 0, railScrape: 0,
    wind: 0, windLow: 0, waves: 0.045, gravel: 0,
    nitroWhine: 0, nitroNoise: 0, nitroFreq: 0,
    master: 0, phase: 'ready', muted: false, paused: false,
  };

  // ------------------------------------------------------------------ graph construction
  function build() {
    const Ctx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!Ctx) return null;
    let ctx = null;
    try {
      ctx = new Ctx();
      const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
      const bq = (type, freq, q) => {
        const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; n.Q.value = q; return n;
      };
      const loopSrc = (buf) => {
        const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s;
      };

      // ---- output chain: layers -> master (smoothed to ~0.35) -> soft limiter -> destination
      const master = g(0);
      let limiter = null;
      try {
        limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -8; limiter.knee.value = 12; limiter.ratio.value = 8;
        limiter.attack.value = 0.002; limiter.release.value = 0.15;
        master.connect(limiter); limiter.connect(ctx.destination);
      } catch (e) {
        limiter = null;
        master.connect(ctx.destination);
      }

      const whiteBuf = makeNoiseBuffer(ctx, 2.0, false, 0x51ed270b);
      const brownBuf = makeNoiseBuffer(ctx, 2.5, true, 0x2f6e2b1);

      // ---- engine: saw(f) + pulse(2f, +6c) + sub(0.5f, -6c) -> shaper -> lowpass -> peaking -> gain
      const osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 54;
      const osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 108; osc2.detune.value = 6;
      const osc3 = ctx.createOscillator(); osc3.type = 'sawtooth'; osc3.frequency.value = 27; osc3.detune.value = -6;
      const eG1 = g(0.40), eG2 = g(0.19), eG3 = g(0.34), engSum = g(0.82);
      osc1.connect(eG1); osc2.connect(eG2); osc3.connect(eG3);
      eG1.connect(engSum); eG2.connect(engSum); eG3.connect(engSum);
      const shaper = ctx.createWaveShaper();
      {
        const n = 1024, curve = new Float32Array(n), k = 2.4;
        for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
        shaper.curve = curve;
        shaper.oversample = '2x';
      }
      const engLP = bq('lowpass', 520, 1.1);
      const engPeak = bq('peaking', 650, 1.3); engPeak.gain.value = 5.5;
      const engGain = g(0);
      engSum.connect(shaper); shaper.connect(engLP); engLP.connect(engPeak); engPeak.connect(engGain); engGain.connect(master);
      osc1.start(); osc2.start(); osc3.start();

      // ---- tyre squeal: white noise -> bandpass 1.6-2.8 kHz (Q 2.5)
      const tireSrc = loopSrc(whiteBuf), tireBP = bq('bandpass', 2100, 2.5), tireGain = g(0);
      tireSrc.connect(tireBP); tireBP.connect(tireGain); tireGain.connect(master);

      // ---- handbrake scrape: noise -> bandpass 400-700 Hz
      const scrapeSrc = loopSrc(whiteBuf), scrapeBP = bq('bandpass', 560, 1.6), scrapeGain = g(0);
      scrapeSrc.connect(scrapeBP); scrapeBP.connect(scrapeGain); scrapeGain.connect(master);

      // ---- guardrail scrape: noise -> bright bandpass, active while railContact
      const railSrc = loopSrc(whiteBuf), railBP = bq('bandpass', 2300, 3.0), railGain = g(0);
      railSrc.connect(railBP); railBP.connect(railGain); railGain.connect(master);

      // ---- wind: noise -> lowpass 180..1500 Hz + separate low-frequency moan band 200..1200 Hz
      const windSrc = loopSrc(whiteBuf), windLP = bq('lowpass', 200, 0.6), windGain = g(0);
      windSrc.connect(windLP); windLP.connect(windGain); windGain.connect(master);
      const windLowLP = bq('lowpass', 220, 0.8), windLowGain = g(0);
      windSrc.connect(windLowLP); windLowLP.connect(windLowGain); windLowGain.connect(master);

      // ---- ocean swell: brown noise -> lowpass 450 Hz + 0.12 Hz LFO (0.032..0.058, always on)
      const waveSrc = loopSrc(brownBuf), waveLP = bq('lowpass', 450, 0.5), waveGain = g(0.045);
      const waveLfo = ctx.createOscillator(); waveLfo.type = 'sine'; waveLfo.frequency.value = 0.12;
      const waveLfoDepth = g(0.013);
      waveSrc.connect(waveLP); waveLP.connect(waveGain); waveGain.connect(master);
      waveLfo.connect(waveLfoDepth); waveLfoDepth.connect(waveGain.gain); waveLfo.start();

      // ---- offroad gravel: noise -> highpass 1.2 kHz -> grain AM (37 Hz) -> gain
      const gravelSrc = loopSrc(whiteBuf), gravelHP = bq('highpass', 1200, 0.7), gravelAM = g(0.62), gravelGain = g(0);
      const grainLfo = ctx.createOscillator(); grainLfo.type = 'triangle'; grainLfo.frequency.value = 37;
      const grainDepth = g(0.34);
      gravelSrc.connect(gravelHP); gravelHP.connect(gravelAM); gravelAM.connect(gravelGain); gravelGain.connect(master);
      grainLfo.connect(grainDepth); grainDepth.connect(gravelAM.gain); grainLfo.start();

      // ---- nitro: turbo whine oscillator 180..320 Hz through bandpass + noise layer
      const whine = ctx.createOscillator(); whine.type = 'sawtooth'; whine.frequency.value = 180;
      const whineBP = bq('bandpass', 540, 2.2), whineGain = g(0);
      whine.connect(whineBP); whineBP.connect(whineGain); whineGain.connect(master); whine.start();

      const nitroSrc = loopSrc(whiteBuf), nitroBP = bq('bandpass', 950, 1.1), nitroNoiseGain = g(0);
      nitroSrc.connect(nitroBP); nitroBP.connect(nitroNoiseGain); nitroNoiseGain.connect(master);

      return {
        ctx, master, limiter,
        osc1, osc2, osc3, engLP, engPeak, engGain,
        tireBP, tireGain, scrapeBP, scrapeGain, railBP, railGain,
        windLP, windGain, windLowLP, windLowGain, waveGain, gravelHP, gravelAM, gravelGain,
        whine, whineBP, whineGain, nitroBP, nitroNoiseGain,
        whiteBuf, brownBuf,
        tgt: {}, tgtMaster: 0,
        lastGear: 1, lastPhase: 'ready', lastTime: 0, lastHitSeq: 0,
        shiftHold: 0, liftPrev: false, thrMemory: 0, wasNitro: false,
        lastPos: 8, lastQuart: 0, lastMark: 0,
        lastPosClock: -10, lastThudClock: -10, revBeepT: 0,
      };
    } catch (err) {
      lastError = String((err && err.message) || err);
      counters.errors++;
      try {
        if (ctx && ctx.close) { const p = ctx.close(); if (p && p.catch) p.catch(() => {}); }
      } catch (e) { /* ignore */ }
      return null;
    }
  }

  // ------------------------------------------------------------------ one-shot voices (self-cleaning)
  function tone(t0, dur, type, freq, peak, freqEnd, attack) {
    const ctx = A.ctx;
    try {
      const top = (ctx.sampleRate || 44100) * 0.42;
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(clampN(num(freq, 440), 20, top), t0);
      if (freqEnd !== undefined) o.frequency.exponentialRampToValueAtTime(clampN(num(freqEnd, freq), 10, top), t0 + dur);
      const gn = ctx.createGain();
      const p = gn.gain;
      const atk = Math.min(attack === undefined ? 0.006 : attack, dur * 0.4);
      p.setValueAtTime(0.0001, t0);
      p.linearRampToValueAtTime(Math.max(0.0002, num(peak, 0.05)), t0 + atk);
      p.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(gn); gn.connect(A.master);
      o.start(t0); o.stop(t0 + dur + 0.03);
      o.onended = () => { try { o.disconnect(); gn.disconnect(); } catch (e) { /* ignore */ } };
    } catch (e) { counters.errors++; }
  }

  function noiseBurst(t0, dur, type, f0, f1, q, peak, attack) {
    const ctx = A.ctx;
    try {
      const top = (ctx.sampleRate || 44100) * 0.42;
      const s = ctx.createBufferSource();
      s.buffer = A.whiteBuf;
      const f = ctx.createBiquadFilter();
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(clampN(f0, 20, top), t0);
      if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(clampN(f1, 20, top), t0 + dur);
      const gn = ctx.createGain();
      const p = gn.gain;
      const atk = Math.min(attack === undefined ? 0.005 : attack, dur * 0.4);
      p.setValueAtTime(0.0001, t0);
      p.linearRampToValueAtTime(Math.max(0.0002, peak), t0 + atk);
      p.exponentialRampToValueAtTime(0.0001, t0 + dur);
      s.connect(f); f.connect(gn); gn.connect(A.master);
      const off = Math.abs(t0 * 0.31) % 1.4;
      s.start(t0, off);
      s.stop(t0 + dur + 0.03);
      s.onended = () => { try { s.disconnect(); f.disconnect(); gn.disconnect(); } catch (e) { /* ignore */ } };
    } catch (e) { counters.errors++; }
  }

  function playStart(t) {
    tone(t, 0.11, 'triangle', 587.33, 0.055, undefined, 0.006);
    tone(t + 0.10, 0.11, 'triangle', 783.99, 0.055, undefined, 0.006);
    tone(t + 0.20, 0.22, 'triangle', 1174.66, 0.062, undefined, 0.006);
    counters.start++;
  }
  function playFinish(t, isBest) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) tone(t + i * 0.095, 0.15, 'triangle', notes[i], 0.06, undefined, 0.008);
    if (isBest) {
      const hi = [1046.5, 1318.51, 1567.98, 2093.0];
      for (let i = 0; i < hi.length; i++) tone(t + 0.46 + i * 0.075, 0.13, 'triangle', hi[i], 0.055, undefined, 0.006);
      counters.best++;
    }
    counters.finish++;
  }
  function playCue(t) {
    tone(t, 0.06, 'triangle', 880, 0.05, undefined, 0.004);
    tone(t + 0.07, 0.08, 'triangle', 1320, 0.05, undefined, 0.004);
    counters.cue++;
  }
  function playOvertake(t) {
    tone(t, 0.065, 'triangle', 783.99, 0.046, undefined, 0.004);
    tone(t + 0.06, 0.065, 'triangle', 987.77, 0.046, undefined, 0.004);
    tone(t + 0.12, 0.09, 'triangle', 1318.51, 0.05, undefined, 0.004);
    counters.over++;
  }
  function playOvertaken(t) {
    tone(t, 0.08, 'triangle', 783.99, 0.042, undefined, 0.004);
    tone(t + 0.09, 0.1, 'triangle', 523.25, 0.042, undefined, 0.004);
    counters.under++;
  }
  function playShiftBlip(t) {
    noiseBurst(t, 0.07, 'bandpass', 1500, 700, 1.6, 0.085, 0.004);
    counters.blip++;
  }
  function playBackfire(t, count) {
    const dl = [0, 0.08, 0.16], ff = [700, 580, 640], pk = [0.13, 0.105, 0.085];
    for (let i = 0; i < count; i++) {
      noiseBurst(t + dl[i], 0.065, 'lowpass', ff[i], ff[i] * 0.45, 0.9, pk[i], 0.004);
      recentPops.push(t + dl[i]);
    }
    if (recentPops.length > 12) recentPops = recentPops.slice(-12);
    counters.pops += count;
  }
  function playWhoosh(t) {
    noiseBurst(t, 0.36, 'bandpass', 400, 2600, 1.3, 0.11, 0.05);
  }
  function playThud(t, strength, kind) {
    const s = clampN(num(strength, 0.8), 0.4, 1.0);
    tone(t, 0.25, 'sine', 75, 0.17 * s, 35, 0.004);
    noiseBurst(t, 0.2, 'lowpass', kind === 1 ? 420 : 300, kind === 1 ? 170 : 110, 0.8, 0.13 * s, 0.004);
    counters.thud++;
  }

  // ------------------------------------------------------------------ parameter glide helper
  function glide(key, param, value, t, tc) {
    const v = num(value, 0);
    const prev = A.tgt[key];
    if (prev !== undefined && Math.abs(prev - v) < 1e-4) return;
    A.tgt[key] = v;
    param.setTargetAtTime(v, t, tc);
  }

  // ------------------------------------------------------------------ unlock / lifecycle
  function resumeCtx() {
    if (!A) return;
    try {
      if (A.ctx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) {
        const p = A.ctx.resume();
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) { /* ignore */ }
  }

  function unlock() {
    if (A) { resumeCtx(); return true; }
    attempts++;
    if (attempts > 24) return false;           // give up quietly when the environment has no audio
    const built = build();
    if (built) {
      A = built;
      if (muted) { A.tgtMaster = 0; }
      resumeCtx();
    }
    return !!A;
  }

  function setMuted(v) {
    muted = !!v;
    layers.muted = muted;
    return muted;
  }
  function toggleMute() { return setMuted(!muted); }
  function isMuted() { return muted; }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!A) return;
      try {
        if (document.hidden) {
          if (A.ctx.state === 'running') { const p = A.ctx.suspend(); if (p && p.catch) p.catch(() => {}); }
        } else if (A.ctx.state === 'suspended') {
          const p = A.ctx.resume(); if (p && p.catch) p.catch(() => {});
        }
      } catch (e) { /* ignore */ }
    });
  }

  // ------------------------------------------------------------------ per-frame update (called from game tick only)
  function update(dt, state, player, uiPaused) {
    const d = clampN(num(dt, 0.016), 0, 0.1);
    clock += d;
    if (!A || !state || !player) return;
    try {
      const ctx = A.ctx;
      const t = ctx.currentTime;
      const running = ctx.state === 'running';
      const paused = !!uiPaused;
      const phase = state.phase === 'racing' || state.phase === 'finished' ? state.phase : 'ready';
      const racing = phase === 'racing';
      const canPlay = running && !paused;

      const vAbs = Math.abs(num(player.v, 0));
      const thr = clampN(num(player.throttle, 0), 0, 1);
      const rpm = clampN(num(player.rpm, 0), 0, 1.05);
      const gear = Math.max(1, Math.round(num(player.gear, 1)));
      const latV = Math.abs(num(player.latV, 0));
      const drift = clampN(num(player.drift, 0), 0, 1);
      const nitroP = clampN(num(player.nitroPower, 0), 0, 1);
      const hb = !!player.handbrake;
      const offroad = !!player.offroad;
      const speedN = clampN(vAbs / 68, 0, 1);

      // ---------- phase / restart bookkeeping + start & finish cues
      const restarted = racing && (A.lastPhase !== 'racing' || num(state.time, 0) < A.lastTime - 0.05);
      if (phase === 'racing' && A.lastPhase !== 'racing') {
        if (canPlay) playStart(t);
      } else if (restarted) {
        if (canPlay) playStart(t);
      } else if (phase === 'finished' && A.lastPhase !== 'finished') {
        if (canPlay) {
          const ft = num(state.finishTime, 0), best = num(state.best, 0);
          playFinish(t, best > 0 && ft > 0 && Math.abs(best - ft) < 1e-6);
        }
      }
      if (restarted) {
        A.shiftHold = 0; A.liftPrev = false; A.thrMemory = 0; A.wasNitro = false;
        A.lastGear = gear; A.lastHitSeq = player.hitFx ? num(player.hitFx.seq, 0) : 0;
        A.lastPos = num(state.pos, 8); A.lastQuart = 0; A.lastMark = 0;
        A.lastPosClock = -10; A.lastThudClock = -10; A.revBeepT = 0;
      }
      A.lastPhase = phase;
      A.lastTime = num(state.time, 0);

      // ---------- gear shift: 60 ms torque-cut dip + short noise blip
      if (racing && !restarted && gear !== A.lastGear) {
        A.shiftHold = 0.06;
        counters.shift++;
        if (canPlay) playShiftBlip(t + 0.008);
      }
      A.lastGear = gear;
      if (A.shiftHold > 0) A.shiftHold = Math.max(0, A.shiftHold - d);

      // ---------- lift-off backfire: throttle released at high rpm -> 2-3 low noise pops ~80 ms apart
      const liftCond = racing && !player.reversing && thr < 0.12 && rpm > 0.45 && vAbs > 8;
      if (liftCond && !A.liftPrev && A.thrMemory > 0.25) {
        const pops = rpm > 0.72 ? 3 : 2;
        counters.backfire++;
        if (canPlay) playBackfire(t + 0.02, pops);
      }
      A.thrMemory = thr > 0.35 ? 1 : Math.max(0, A.thrMemory - d * 0.8);
      A.liftPrev = liftCond;

      // ---------- engine: f = 48 + rpm*150 + gear*6, glide 0.03-0.05 s
      const baseF = 48 + rpm * 150 + gear * 6;
      let engTarget;
      if (racing) engTarget = 0.085 + thr * 0.125 + rpm * 0.06 + nitroP * 0.035;
      else engTarget = phase === 'finished' ? 0.05 : 0.045;      // idle purr on title / finish screens
      if (racing && A.shiftHold > 0) engTarget *= 0.45;
      engTarget = clampN(engTarget, 0, 0.36);
      const cutoff = clampN(350 + (0.55 * thr + 0.45 * rpm + 0.20 * nitroP) * 2050, 350, 2400);
      const peakF = clampN(400 + (0.5 * rpm + 0.5 * thr) * 800, 400, 1200);
      const engTc = A.shiftHold > 0 ? 0.015 : 0.045;

      glide('f1', A.osc1.frequency, baseF, t, 0.035);
      glide('f2', A.osc2.frequency, baseF * 2, t, 0.035);
      glide('f3', A.osc3.frequency, baseF * 0.5, t, 0.035);
      glide('eng', A.engGain.gain, engTarget, t, engTc);
      glide('cut', A.engLP.frequency, cutoff, t, 0.04);
      glide('peak', A.engPeak.frequency, peakF, t, 0.05);

      // ---------- tyres / handbrake scrape / guardrail scrape
      const slipN = clampN(latV / 14, 0, 1);
      const tireT = racing ? clampN(0.02 + drift * 0.16 + slipN * 0.05, 0, 0.23) : 0;
      const tireF = clampN(1900 + (drift * 0.55 + slipN * 0.45) * 900, 1600, 2800);
      const scrapeT = (racing && hb && vAbs > 2) ? clampN(vAbs / 20, 0, 1) * 0.06 : 0;
      const scrapeF = 420 + clampN(vAbs / 40, 0, 1) * 260;
      const railT = (racing && state.railContact && vAbs > 3) ? clampN(vAbs / 35, 0, 1) * 0.055 : 0;

      glide('tire', A.tireGain.gain, tireT, t, 0.05);
      glide('tireF', A.tireBP.frequency, tireF, t, 0.08);
      glide('scrape', A.scrapeGain.gain, scrapeT, t, 0.04);
      glide('scrapeF', A.scrapeBP.frequency, scrapeF, t, 0.06);
      glide('rail', A.railGain.gain, railT, t, 0.05);

      // ---------- wind (main 180-1500 Hz + low-freq moan 200-1200 Hz)
      const windT = (0.03 + speedN * 0.10) * (racing ? 1 : (phase === 'finished' ? 0.25 : 0.4));
      const windF = 180 + speedN * 1320;
      const windLowT = racing ? speedN * 0.08 : 0;
      const windLowF = 200 + speedN * 1000;

      glide('wind', A.windGain.gain, windT, t, 0.08);
      glide('windF', A.windLP.frequency, windF, t, 0.1);
      glide('windLow', A.windLowGain.gain, windLowT, t, 0.1);
      glide('windLowF', A.windLowLP.frequency, windLowF, t, 0.1);

      // ---------- offroad gravel
      const gravelT = (racing && offroad && vAbs > 6) ? clampN((vAbs - 6) / 34, 0, 1) * 0.09 : 0;
      glide('gravel', A.gravelGain.gain, gravelT, t, 0.07);

      // ---------- nitro: activation whoosh + turbo whine 180-320 Hz + noise layer
      const nitroOn = racing && !!(player.nitroActive || nitroP > 0.08);
      const nitroNow = racing && !!player.nitroActive;
      if (nitroNow && !A.wasNitro) {
        counters.whoosh++;
        if (canPlay) playWhoosh(t);
      }
      A.wasNitro = nitroNow;
      const whineT = nitroOn ? clampN(0.02 + nitroP * 0.045, 0, 0.065) : 0;
      const whineF = 180 + nitroP * 140;
      const nitroNoiseT = nitroOn ? nitroP * 0.06 : 0;

      glide('whine', A.whineGain.gain, whineT, t, 0.06);
      glide('whineF', A.whine.frequency, whineF, t, 0.06);
      glide('whineBP', A.whineBP.frequency, whineF * 3, t, 0.06);
      glide('nitroNoise', A.nitroNoiseGain.gain, nitroNoiseT, t, 0.06);

      // ---------- collisions (guardrail / car contact) -> thud, >= 0.15 s cooldown
      const hf = player.hitFx;
      const seq = hf ? num(hf.seq, 0) : 0;
      if (seq !== A.lastHitSeq) {
        A.lastHitSeq = seq;
        if (canPlay && racing && (clock - A.lastThudClock) >= 0.15) {
          A.lastThudClock = clock;
          playThud(t, hf.strength, hf.kind);
        } else counters.hitsIgnored++;
      }

      // ---------- progress cues (25/50/75 %, every 200 m) + overtake / overtaken jingles
      if (racing && !restarted) {
        const prog = clampN(-num(player.z, 0), 0, ROAD_RANGE);
        const qi = Math.floor(prog / (ROAD_RANGE * 0.25));
        if (qi > A.lastQuart) {
          if (qi <= 3 && A.lastQuart < qi) {
            A.lastQuart = qi;
            if (canPlay) playCue(t);
          } else A.lastQuart = qi;
        }
        const mi = Math.floor(prog / 200);
        if (mi > A.lastMark) {
          const crossed = A.lastMark < 9 && Math.min(mi, 9) > A.lastMark;
          A.lastMark = mi;
          if (crossed && canPlay) playCue(t);
        }
        const pos = num(state.pos, 8);
        if (pos !== A.lastPos) {
          const gained = pos < A.lastPos;
          A.lastPos = pos;
          if (canPlay && num(state.time, 0) > 0.5 && (clock - A.lastPosClock) > 0.6) {
            A.lastPosClock = clock;
            if (gained) playOvertake(t); else playOvertaken(t);
          }
        }
      }

      // ---------- reverse beeper
      if (racing && player.v < -0.3) {
        A.revBeepT -= d;
        if (A.revBeepT <= 0) {
          A.revBeepT = 0.45;
          if (canPlay) {
            tone(t, 0.09, 'triangle', 700, 0.045, undefined, 0.004);
            counters.reverseBeep++;
          }
        }
      } else A.revBeepT = 0;

      // ---------- master: smoothed to ~0.35, hard zero when muted or paused
      const mTarget = (muted || paused) ? 0 : MASTER_LEVEL;
      if (mTarget !== A.tgtMaster) {
        A.tgtMaster = mTarget;
        const p = A.master.gain;
        if (mTarget === 0) {
          p.cancelScheduledValues(t);
          p.setTargetAtTime(0, t, 0.012);
          p.setValueAtTime(0, t + 0.055);
        } else {
          p.cancelScheduledValues(t);
          p.setTargetAtTime(mTarget, t, 0.04);
        }
      }

      // ---------- introspection snapshot (targets)
      layers.engine = engTarget; layers.engineFreq = baseF;
      layers.engineCutoff = cutoff; layers.enginePeak = peakF; layers.shiftHold = A.shiftHold;
      layers.tire = tireT; layers.tireFreq = tireF; layers.handbrakeScrape = scrapeT; layers.railScrape = railT;
      layers.wind = windT; layers.windLow = windLowT; layers.gravel = gravelT;
      layers.nitroWhine = whineT; layers.nitroNoise = nitroNoiseT; layers.nitroFreq = whineF;
      layers.master = mTarget; layers.phase = phase; layers.muted = muted; layers.paused = paused;
    } catch (err) {
      lastError = String((err && err.message) || err);
      counters.errors++;
    }
  }

  return {
    unlock,
    update,
    setMuted,
    toggleMute,
    isMuted,
    get muted() { return muted; },
    get ready() { return !!A; },
    get ctx() { return A ? A.ctx : null; },
    get master() { return A ? A.master : null; },
    get state() { return A ? A.ctx.state : 'none'; },
    get graph() { return A; },
    get layers() { return layers; },
    get counters() { return counters; },
    get recentPops() { return recentPops.slice(); },
    get lastError() { return lastError; },
  };
}
