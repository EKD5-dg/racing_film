// web/story_engine.js — 剧情模式导演引擎（owner: story-engine）
// 契约：方案 contract §4 + docs/story_mode/story_design.md §4–§9。
// 入口：export async function bootStory(gameApi)（由 game.js 在 ?story=1 时动态 import 后调用）。
// 只读取 web/story.js 的纯数据、通过 gameApi（window.__game）调用 game.js 钩子、
// 操作 play.html 约定的 DOM id；不碰 Three.js / 物理公式；对缺失节点与缺失钩子全部容错。
// 所有故事计时统一由引擎内 storyClock（onTick 的 dt 累加）驱动，不使用 setTimeout。

import {
  CHARACTERS, CHAPTERS, STATE_VARS, DEFAULT_STATE, ENDINGS, UI_TEXT, SAVE_KEYS,
} from './story.js';

// ============================================================================
// 0. 常量与通用小工具
// ============================================================================
const CH_IDS = ['ch0', 'ch1', 'ch2', 'ch3', 'ch4'];
const ALL_SAVE_CHAPTERS = ['ch0', 'ch1', 'ch2', 'ch3', 'ch4', 'done'];
const ENDING_IDS = ['A', 'B', 'C', 'D'];

const RADIO_RULES = {
  END_COOLDOWN: 0.45,
  SPEAKER_COOLDOWN: 3.5,
  HIGH_INTERRUPT_MIN: 0.8,
  MIN_GAP_HIGH: 0.5,
  MIN_GAP_NORMAL: 1.2,
  QUEUE_MAX: 4,
  BUDGET_MAX: 14,
  LOW_WAIT_MAX: 4.0,
  LOW_INDEP_MIN_END: 0.8,
  REACTION_BUCKET: 2.0,
  RAIL_MERGE_WINDOW: 1.0,
  START_MIN_TIME: 1.8,
  VOID_CARD_SEC: 1.2,
  CHOICE_TIMEOUT_DEFAULT: 4,
  TYPE_SPEED: 30,
};
const PRIO_RANK = { high: 0, normal: 1, low: 2 };
const REACTION_TRIGGERS = { overtake: true, overtaken: true, nitro: true, place: true };
const BLOCKED_UI_SELECTOR = '#story-layer, #chapter-card, #ov-panel, #story-void-card';

// 兜底角色名（CHARACTERS 缺项时用）
const FALLBACK_NAMES = {
  narrator: '旁白', pa: '机台', player: '三号位',
  laozhou: '老周', kai: '凯', lan: '岚', yinhu: '银狐', sun: '隼',
};
const FALLBACK_PORTRAITS = {
  laozhou: './assets/story/portrait_laozhou.jpg',
  kai: './assets/story/portrait_kai.jpg',
  lan: './assets/story/portrait_lan.jpg',
  yinhu: './assets/story/portrait_yinhu.jpg',
  sun: './assets/story/portrait_sun.jpg',
};
const SPEAKER_CHARACTERS = ['laozhou', 'kai', 'lan', 'yinhu', 'sun'];

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function clone(v) {
  if (v === null || v === undefined) return v;
  try { return JSON.parse(JSON.stringify(v)); } catch (err) { return v; }
}
function addUnique(arr, v) { if (Array.isArray(arr) && !arr.includes(v)) arr.push(v); }
function isFiniteNum(v) { return typeof v === 'number' && isFinite(v); }

// UI_TEXT 兜底（数据缺失时仍可运行）
function T(key, fallback) {
  return (UI_TEXT && UI_TEXT[key] !== undefined && UI_TEXT[key] !== null) ? UI_TEXT[key] : fallback;
}
function endingDef(letter) {
  const E = (ENDINGS && ENDINGS[letter]) ? ENDINGS[letter] : null;
  return E || { id: letter, title: '', tag: '结局 ' + letter, lines: [] };
}

// ============================================================================
// 1. DOM 帮助（全部容错：节点缺失时不抛错）
// ============================================================================
function $(id) {
  try { return (typeof document !== 'undefined' && document) ? document.getElementById(id) : null; }
  catch (err) { return null; }
}
function setText(id, txt) {
  const el = $(id);
  if (el) el.textContent = (txt === null || txt === undefined) ? '' : String(txt);
}
function setShow(id, on) {
  const el = $(id);
  if (el && el.classList) el.classList.toggle('show', !!on);
}
function hasShow(id) {
  const el = $(id);
  return !!(el && el.classList && el.classList.contains('show'));
}
function setHiddenShow(id, on) {
  const el = $(id);
  if (!el) return;
  el.hidden = !on;
  if (el.classList) el.classList.toggle('show', !!on);
}
function setStageAtmo(ch) {
  const stage = $('stage');
  if (!stage) return;
  if (ch && ch.atmosphere) stage.setAttribute('data-atmo', ch.atmosphere);
  else stage.removeAttribute('data-atmo');
}
function createButton(className, dataset, text) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const b = document.createElement('button');
  b.type = 'button';
  if (b.className !== undefined) b.className = className;
  if (b.setAttribute) {
    if (dataset) for (const k in dataset) b.setAttribute(k, String(dataset[k]));
    if (b.getAttribute) b.setAttribute('type', 'button');
  }
  b.textContent = (text === null || text === undefined) ? '' : String(text);
  return b;
}
function clearBox(id) { const box = $(id); if (box) box.innerHTML = ''; }

// ============================================================================
// 2. 模块级运行态
// ============================================================================
let engine = null;          // 引擎单例
let save = null;            // akina_story_v1 内存态
let dlg = null;             // 阻塞式 DOM 对话态
let epi = null;             // 落笔模块 UI 态
let storyHook = null;       // window.__story
const evq = [];             // game.js 事件队列（onTick 内按发生顺序消费）

const radio = {
  current: null,            // {entry, text, who, speaker, startClock, dur, priority, mustPlay, isChain, batchId, batch}
  queue: [],                // 等待中的 normal/low {entry, enqueuedClock, seq, batch, batchId}
  highQueue: [],            // 等待中的 high / chain 块 {entry, batchId, batch, seq} 或 {chain:[...], batchId, batch, seq}
  chainRemainder: [],       // must-play 链尾 {entry, isChainTail:true, batchId, batch}
  bucket: null,             // 反应桶 {item, startClock}
  played: [],               // 已起播 id 列表
  log: [],                  // getRadioLog() 返回的 id 列表
  dropped: 0,
  playedCount: 0,
  lastEndClock: -1e9,
  lastStartClock: -1e9,
  speakerEnd: Object.create(null),  // who -> 上次结束时刻
  lastBatchId: null,
  batchSeq: 0,
  seq: 0,
};

// ============================================================================
// 3. 时间 / 占位符 / 文案
// ============================================================================
function fmtTime(t) {
  let v = Number(t);
  if (!isFinite(v) || v < 0) v = 0;
  const total = Math.round(v * 100);
  const mm = Math.floor(total / 6000);
  const rem = total - mm * 6000;
  const sec = Math.floor(rem / 100);
  const cs = rem % 100;
  return mm + ':' + String(sec).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
}
function fmtDelta(v) {
  const n = Number(v);
  if (!isFinite(n)) return '+0.00';
  const r = Math.round(n * 100) / 100;
  if (r === 0) return '+0.00';
  return (r > 0 ? '+' : '-') + Math.abs(r).toFixed(2);
}
function lanCallValue(lanReply) {
  if (lanReply === '回怼') return '嘴还挺硬';
  if (lanReply === '接梗') return '有点意思';
  if (lanReply === '装聋') return '装聋的';
  return '三号位';
}
function laozhouCallValue(kFace) {
  if (kFace === '坦白' || kFace === '嘴硬' || kFace === '反问') return '小子';
  return '喂';
}
function ledgerCleanNow() {
  const L = save && save.ledger ? save.ledger : {};
  return (Number(L.railHits) || 0) === 0 && (L.nitro === null || L.nitro === undefined);
}
function ledgerClauseText() {
  const L = save && save.ledger ? save.ledger : {};
  const hits = Number(L.railHits) || 0;
  const hasNitro = (L.nitro !== null && L.nitro !== undefined);
  if (hits > 0 && hasNitro) return '重撞 ' + hits + ' 次 / 踩过氮气';
  if (hits > 0) return '重撞 ' + hits + ' 次';
  if (hasNitro) return '踩过氮气';
  return '';
}

function fmtCtx(overrides) {
  const g = api();
  const st = (g && g.state) || {};
  const run = engine ? engine.run : null;
  const out = run && run.outcome ? run.outcome : null;
  const splits = (out && Array.isArray(out.splits)) ? out.splits : (Array.isArray(st.splits) ? st.splits : [0, 0, 0]);
  const finishTime = (out && out.finishTime != null) ? Number(out.finishTime) : (Number(st.finishTime) || 0);
  const pos = (out && out.pos != null && run && run.finishReceived) ? Number(out.pos) : (Number(st.pos) || 3);
  const railHit = run ? (Number(run.railHit) || 0) : (Number(st.railHit) || 0);
  const scrapes = run ? (Number(run.scrapes) || 0) : 0;
  const bill = 200 * railHit;
  const fee = Math.max(0, 2000 - bill);
  const ch = currentChapter();
  const predYin = (ch && ch.predYin != null) ? Number(ch.predYin) : 57.5;
  const kFace = (save && save.kai) ? save.kai.k_face : '未定';
  const lanReply = (save && save.lan) ? save.lan.lan_reply : '未定';
  const alias = (overrides && overrides.alias !== undefined) ? overrides.alias : (engine ? engine.aliasText : null);
  const t25 = Number(splits[0]) || 0, t50 = Number(splits[1]) || 0, t75 = Number(splits[2]) || 0;
  const ctx = {
    T25: fmtTime(t25), T50: fmtTime(t50), T75: fmtTime(t75), Tfin: fmtTime(finishTime),
    d25: fmtDelta(t25 - 26.0), d50: fmtDelta(t50 - 50.0), d75: fmtDelta(t75 - 68.1), dfin: fmtDelta(finishTime - 88.0),
    pos: String(pos), railHit: String(railHit), bill: String(bill), fee: String(fee), scrapes: String(scrapes),
    N: String(pos), '代号': alias == null ? '' : String(alias),
    asks: String((save && save.ask && Number(save.ask.asks)) || 0),
    ledgerClause: ledgerClauseText(),
    predYin: fmtTime(predYin),
    lanCall: lanCallValue(lanReply),
    laozhouCall: laozhouCallValue(kFace),
  };
  if (overrides) {
    for (const k in overrides) {
      if (k === 'alias') continue;
      ctx[k] = overrides[k];
    }
  }
  return ctx;
}

function fmtText(tpl, ctx) {
  if (tpl === null || tpl === undefined) return '';
  let s = String(tpl);
  if (s.indexOf('{') >= 0) {
    const c = ctx || fmtCtx();
    s = s.replace(/\{([^{}]+)\}/g, (m, key) => (
      Object.prototype.hasOwnProperty.call(c, key) && c[key] !== undefined && c[key] !== null ? String(c[key]) : ''
    ));
    s = s.replace(/\{[^{}]*\}/g, ''); // 无残留花括号
  }
  if (s.indexOf('undefined') >= 0) s = s.replace(/undefined/g, '');
  if (s.indexOf('NaN') >= 0) s = s.replace(/NaN/g, '');
  return s;
}
function visibleLen(text) {
  const s = String(text || '').replace(/\s+/g, '');
  return Array.from(s).length;
}

// ============================================================================
// 4. 存档 / 碑面（localStorage 容错）
// ============================================================================
function cloneDefaultState() {
  return clone(DEFAULT_STATE || {
    version: 1, chapter: 'ch0', trust: '未定',
    ledger: { fee: 2000, railHits: 0, scrapes: 0, scrapeSec: 0, perChapter: [0, 0, 0, 0, 0], cleanChapters: [], nitro: null, attempts: [0, 0, 0, 0, 0], lastVoid: [null, null, null, null, null], lastVoidAt: [null, null, null, null, null] },
    kai: { k_face: '未定', beat_kai: null }, lan: { lan_reply: '未定', beat_lan: null },
    yin: { yin_deal: '未定', yin_proved: null, yin_reveal: null }, ask: { asks: 0, name_asked: null },
    unlocked: { chapters: [], endings: [] },
  });
}
function normArray5(arr, fill) {
  const out = [];
  for (let i = 0; i < 5; i++) {
    const v = Array.isArray(arr) ? arr[i] : undefined;
    out.push(v === undefined ? fill : v);
  }
  return out;
}
function normalizeSave(raw) {
  const base = cloneDefaultState();
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return base;
  try {
    if (ALL_SAVE_CHAPTERS.includes(raw.chapter)) base.chapter = raw.chapter;
    if (['未定', '师承', '野路'].includes(raw.trust)) base.trust = raw.trust;
    const L = (raw.ledger && typeof raw.ledger === 'object') ? raw.ledger : {};
    const BL = base.ledger;
    BL.fee = 2000;
    if (isFinite(Number(L.railHits))) BL.railHits = Math.max(0, Math.floor(Number(L.railHits)));
    if (isFinite(Number(L.scrapes))) BL.scrapes = Math.max(0, Math.floor(Number(L.scrapes)));
    if (isFinite(Number(L.scrapeSec))) BL.scrapeSec = Math.max(0, Number(L.scrapeSec));
    BL.perChapter = normArray5(L.perChapter, 0).map((v) => (isFinite(Number(v)) ? Number(v) : 0));
    BL.attempts = normArray5(L.attempts, 0).map((v) => (isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0));
    BL.lastVoid = normArray5(L.lastVoid, null).map((v) => (v === 'rail' || v === 'timeout' || v === 'manual' ? v : null));
    BL.lastVoidAt = normArray5(L.lastVoidAt, null).map((v) => {
      if (v === null || v === undefined) return null;
      return isFinite(Number(v)) ? Number(v) : null;
    });
    BL.nitro = (L.nitro === null || L.nitro === undefined) ? null : (Number.isInteger(Number(L.nitro)) && Number(L.nitro) >= 0 && Number(L.nitro) <= 3 ? Number(L.nitro) : null);
    BL.cleanChapters = Array.isArray(L.cleanChapters) ? L.cleanChapters.filter((c) => CH_IDS.includes(c)) : [];
    const kai = (raw.kai && typeof raw.kai === 'object') ? raw.kai : {};
    if (['未定', '坦白', '嘴硬', '反问', '未答'].includes(kai.k_face)) base.kai.k_face = kai.k_face;
    if (kai.beat_kai === true || kai.beat_kai === false) base.kai.beat_kai = kai.beat_kai;
    const lan = (raw.lan && typeof raw.lan === 'object') ? raw.lan : {};
    if (['未定', '回怼', '装聋', '接梗', '未答'].includes(lan.lan_reply)) base.lan.lan_reply = lan.lan_reply;
    if (lan.beat_lan === true || lan.beat_lan === false) base.lan.beat_lan = lan.beat_lan;
    const yin = (raw.yin && typeof raw.yin === 'object') ? raw.yin : {};
    if (['未定', '接受', '假意接受', '当场拒绝'].includes(yin.yin_deal)) base.yin.yin_deal = yin.yin_deal;
    if (yin.yin_proved === true || yin.yin_proved === false) base.yin.yin_proved = yin.yin_proved;
    if (yin.yin_reveal === 'full' || yin.yin_reveal === 'partial' || yin.yin_reveal === 'none') base.yin.yin_reveal = yin.yin_reveal;
    const ask = (raw.ask && typeof raw.ask === 'object') ? raw.ask : {};
    if (isFinite(Number(ask.asks))) base.ask.asks = Math.max(0, Math.floor(Number(ask.asks)));
    if (ask.name_asked === true || ask.name_asked === false || ask.name_asked === null) base.ask.name_asked = ask.name_asked;
    const un = (raw.unlocked && typeof raw.unlocked === 'object') ? raw.unlocked : {};
    base.unlocked.chapters = Array.isArray(un.chapters) ? un.chapters.filter((c) => CH_IDS.includes(c)) : [];
    base.unlocked.endings = Array.isArray(un.endings) ? un.endings.filter((e) => ENDING_IDS.includes(e)) : [];
  } catch (err) {
    return cloneDefaultState();
  }
  return base;
}

const STATE_KEY = () => (SAVE_KEYS && SAVE_KEYS.state) || 'akina_story_v1';
const EPITAPH_KEY = () => (SAVE_KEYS && SAVE_KEYS.epitaph) || 'akina_story_epitaph';

function persistSave() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    const copy = clone(save);
    // ask.name_asked 是终章单趟内存值（contract 4.8：仅内存；boot/刷新/done 一律清回 null）
    if (copy && copy.ask) copy.ask.name_asked = null;
    localStorage.setItem(STATE_KEY(), JSON.stringify(copy));
  } catch (err) { /* 存储不可用时保持内存态 */ }
}
// 定向提交 ask.asks：可选追问可能在结算 DOM 中点击，此时内存 save 已含 finish 帧采样
// （ledger / beat_kai / beat_lan / yin_proved …），不能整包 persistSave，否则提前提交本章结果。
// 刷新/退出后未关闭的赛后 DOM 应按未提交处理（story_design §5.5）。
function persistAskOnly() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    const raw = loadSaveRaw();
    const copy = (raw && typeof raw === 'object' && raw.version === 1) ? raw : cloneDefaultState();
    const ask = (copy.ask && typeof copy.ask === 'object') ? copy.ask : {};
    ask.asks = Math.max(0, Math.floor(Number(save && save.ask && save.ask.asks) || 0));
    ask.name_asked = null; // 单趟值，永不落盘
    copy.ask = ask;
    localStorage.setItem(STATE_KEY(), JSON.stringify(copy));
  } catch (err) { /* 存储不可用时保持内存态 */ }
}
function loadSaveRaw() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    const raw = localStorage.getItem(STATE_KEY());
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) { return null; }
}
function loadEpitaph() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    const raw = localStorage.getItem(EPITAPH_KEY());
    if (!raw) return null;
    const e = JSON.parse(raw);
    if (e && typeof e === 'object' && typeof e.text === 'string') return e;
  } catch (err) { /* ignore */ }
  return null;
}
function persistEpitaph(ep) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    localStorage.setItem(EPITAPH_KEY(), JSON.stringify(ep));
  } catch (err) { /* ignore */ }
}

// 变量读写（点路径；tk_face/lan_reply 等别名）
function setVar(path, value) {
  if (!path) return false;
  const p = String(path);
  let target = save;
  let key = p;
  if (p === 'trust') { target = save; key = 'trust'; }
  else if (p === 'yin_deal') { target = save.yin; key = 'yin_deal'; }
  else if (p === 'k_face' || p === 'kai.k_face') { target = save.kai; key = 'k_face'; }
  else if (p === 'lan_reply' || p === 'lan.lan_reply') { target = save.lan; key = 'lan_reply'; }
  else if (p === 'name_asked' || p === 'ask.name_asked') { target = save.ask; key = 'name_asked'; }
  else if (p.indexOf('.') >= 0) {
    const parts = p.split('.');
    target = save;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!target[parts[i]] || typeof target[parts[i]] !== 'object') target[parts[i]] = {};
      target = target[parts[i]];
    }
    key = parts[parts.length - 1];
  }
  if (!target) return false;
  target[key] = value;
  if (p === 'trust' || p === 'yin_deal') persistSave(); // 赛前选择即刻持久化
  return true;
}
function getVar(path) {
  const p = String(path);
  if (p === 'trust') return save.trust;
  if (p === 'yin_deal' || p === 'yin.yin_deal') return save.yin ? save.yin.yin_deal : '未定';
  if (p === 'k_face' || p === 'kai.k_face') return save.kai ? save.kai.k_face : '未定';
  if (p === 'lan_reply' || p === 'lan.lan_reply') return save.lan ? save.lan.lan_reply : '未定';
  if (p === 'name_asked' || p === 'ask.name_asked') return save.ask ? save.ask.name_asked : null;
  if (p.indexOf('.') >= 0) {
    const parts = p.split('.');
    let cur = save;
    for (let i = 0; i < parts.length; i++) { if (!cur) return undefined; cur = cur[parts[i]]; }
    return cur;
  }
  return save[p];
}
function isVarSet(path) {
  const v = getVar(path);
  return v !== null && v !== undefined && v !== '' && v !== '未定';
}

// ============================================================================
// 5. 章节 / ctx / 条件求值（contract §2.4 / §2.5 / §4.4）
// ============================================================================
function api() {
  if (engine && engine.api) return engine.api;
  return (typeof window !== 'undefined' && window.__game) ? window.__game : null;
}
function currentChapter() {
  if (!engine || !Array.isArray(CHAPTERS)) return null;
  return CHAPTERS[engine.chapterIndex] || null;
}
function curIdx() { return engine ? engine.chapterIndex : 0; }
function chapterId() {
  const ch = currentChapter();
  return ch ? ch.id : null;
}
function curRoadLen() {
  const g = api();
  const pl = g && g.player;
  if (!pl) return 0;
  try {
    if (typeof g.roadLen === 'function') {
      const v = Number(g.roadLen(pl.z));
      if (isFinite(v)) return v;
    }
  } catch (err) { /* fallthrough */ }
  return -Number(pl.z || 0);
}
function livePos() {
  const run = engine ? engine.run : null;
  const st = (api() && api().state) || {};
  if (run && run.finishReceived && run.outcome && run.outcome.pos != null) return Number(run.outcome.pos);
  return Number(st.pos) || 3;
}
function liveFinishTime() {
  const run = engine ? engine.run : null;
  const st = (api() && api().state) || {};
  if (run && run.finishReceived && run.outcome && run.outcome.finishTime != null) return Number(run.outcome.finishTime);
  return Number(st.finishTime) || 0;
}

function baseCtx() {
  const g = api();
  const st = (g && g.state) || {};
  const run = engine ? engine.run : null;
  const L = save.ledger || {};
  const ch = currentChapter();
  const splits = Array.isArray(st.splits) ? st.splits : [0, 0, 0];
  const th = (ch && ch.thresholds && typeof ch.thresholds === 'object') ? ch.thresholds : {};
  const t25 = th.t25 != null ? Number(th.t25) : 26.0;
  const t50 = th.t50 != null ? Number(th.t50) : 50.0;
  const t75 = th.t75 != null ? Number(th.t75) : 68.1;
  const clean = ledgerCleanNow();
  const idx = curIdx();
  const kFace = (save.kai && save.kai.k_face) || '未定';
  const lanReply = (save.lan && save.lan.lan_reply) || '未定';
  return {
    // 枚举（原始存储值）
    trust: save.trust,
    kFace,
    lanReply,
    yinDeal: (save.yin && save.yin.yin_deal) || '未定',
    yinReveal: save.yin ? save.yin.yin_reveal : null,
    lastVoidIs: (save.ledger && Array.isArray(save.ledger.lastVoid)) ? save.ledger.lastVoid[idx] : null,
    voidReason: run ? run.voidReason : null,
    // 布尔
    beatKai: !!(save.kai && save.kai.beat_kai === true),
    beatLan: !!(save.lan && save.lan.beat_lan === true),
    yinProved: !!(save.yin && save.yin.yin_proved === true),
    nameAsked: !!(save.ask && save.ask.name_asked === true),
    nitroUsed: !!(run && run.nitroUsed),
    ledgerClean: clean,
    ledgerDirty: !clean,
    fullDelivered: save.trust === '师承' && clean,
    railCleanSoFar: ((Number(L.railHits) || 0) + (run ? (Number(run.railHit) || 0) : 0)) === 0,
    kaiReveal: !!(run && run.kaiReveal),
    laozhouPraise: kFace === '坦白' && !!(save.kai && save.kai.beat_kai === true),
    splitsGatesOk: (Number(splits[0]) > 0 && Number(splits[1]) > 0 && Number(splits[2]) > 0 &&
      Number(splits[0]) <= t25 && Number(splits[1]) <= t50 && Number(splits[2]) <= t75),
    // 特殊字符串
    yinPredOutcome: run ? run.yinPredOutcome : null,
  };
}

const ENUM_KEYS = ['trust', 'kFace', 'lanReply', 'yinDeal', 'yinReveal', 'lastVoidIs', 'voidReason', 'yinPredOutcome'];
const BOOL_KEYS = ['beatKai', 'beatLan', 'yinProved', 'nameAsked', 'nitroUsed', 'ledgerClean', 'ledgerDirty', 'fullDelivered', 'railCleanSoFar', 'kaiReveal', 'laozhouPraise', 'splitsGatesOk'];
const NUM_KEYS = ['pos', 'posNot', 'asksMin', 'asksEq', 'railHitEq', 'railHitGt', 'railHitMin', 'railHitMax', 'ledgerRailHitsMin', 'scrapesMin', 'attemptsMin', 'attemptsEq', 'attemptsLt', 'prevChRailHitsEq', 'lastVoidAtLt', 'finishTimeLt', 'finishTimeLte', 'roadLenLt', 'roadLenMin'];
const WARNED_COND_KEYS = Object.create(null);

function matchEnum(actual, expected) {
  if (Array.isArray(expected)) return expected.includes(actual);
  return actual === expected;
}
function evalCondNum(key, v) {
  const run = engine ? engine.run : null;
  const g = api();
  const st = (g && g.state) || {};
  const L = save.ledger || {};
  const idx = curIdx();
  const n = Number(v);
  switch (key) {
    case 'pos': return livePos() === n;
    case 'posNot': return livePos() !== n;
    case 'asksMin': return ((Number(save.ask && save.ask.asks) || 0) >= n);
    case 'asksEq': return ((Number(save.ask && save.ask.asks) || 0) === n);
    case 'railHitEq': return ((run ? Number(run.railHit) || 0 : Number(st.railHit) || 0) === n);
    case 'railHitGt': return ((run ? Number(run.railHit) || 0 : Number(st.railHit) || 0) > n);
    case 'railHitMin': return ((run ? Number(run.railHit) || 0 : Number(st.railHit) || 0) >= n);
    case 'railHitMax': return ((run ? Number(run.railHit) || 0 : Number(st.railHit) || 0) <= n);
    case 'ledgerRailHitsMin': return ((Number(L.railHits) || 0) >= n);
    case 'scrapesMin': return ((run ? Number(run.scrapes) || 0 : 0) >= n);
    case 'attemptsMin': return (((Number(L.attempts && L.attempts[idx])) || 0) >= n);
    case 'attemptsEq': return (((Number(L.attempts && L.attempts[idx])) || 0) === n);
    case 'attemptsLt': return (((Number(L.attempts && L.attempts[idx])) || 0) < n);
    case 'prevChRailHitsEq': return (idx >= 1 && (Number(L.perChapter && L.perChapter[idx - 1]) || 0) === n);
    case 'lastVoidAtLt': {
      const lv = (L.lastVoidAt && Array.isArray(L.lastVoidAt)) ? L.lastVoidAt[idx] : null;
      return lv !== null && lv !== undefined && Number(lv) < n;
    }
    case 'finishTimeLt': { const ft = liveFinishTime(); return ft > 0 && ft < n; }
    case 'finishTimeLte': { const ft = liveFinishTime(); return ft > 0 && ft <= n; }
    case 'roadLenLt': return curRoadLen() < n;
    case 'roadLenMin': return curRoadLen() >= n;
    default: return false;
  }
}
function evalCondObj(cond) {
  if (cond === null || cond === undefined) return true;
  if (typeof cond !== 'object') return true;
  if (Array.isArray(cond)) {
    if (cond.length === 0) return true;
    for (let i = 0; i < cond.length; i++) if (evalCondObj(cond[i])) return true;
    return false;
  }
  const ctx = baseCtx();
  for (const key in cond) {
    if (!Object.prototype.hasOwnProperty.call(cond, key)) continue;
    const expected = cond[key];
    if (ENUM_KEYS.includes(key)) {
      if (!matchEnum(ctx[key], expected)) return false;
    } else if (BOOL_KEYS.includes(key)) {
      if (!!ctx[key] !== !!expected) return false;
    } else if (NUM_KEYS.includes(key)) {
      if (!evalCondNum(key, expected)) return false;
    } else {
      if (!WARNED_COND_KEYS[key]) {
        WARNED_COND_KEYS[key] = true;
        if (typeof console !== 'undefined' && console.warn) console.warn('[story] unknown cond key:', key);
      }
      return false;
    }
  }
  return true;
}
function evalCond(cond) { return evalCondObj(cond); }

// 差距条件（contract §2.5 符号约定：世界 z 越小越靠前）
function evalGapObj(g) {
  if (!g || typeof g !== 'object') return true;
  const G = api();
  const pl = G && G.player;
  const ais = G && Array.isArray(G.aiCars) ? G.aiCars : null;
  if (!pl || !ais) return false;
  const ai = ais[Number(g.ai)];
  if (!ai) return false;
  let expr;
  switch (g.mode) {
    case 'abs': expr = Math.abs(pl.z - ai.z); break;
    case 'playerBehind': expr = pl.z - ai.z; break;
    case 'playerAhead': expr = ai.z - pl.z; break;
    case 'aiBehind': expr = ai.z - pl.z; break;
    default: return false;
  }
  if (g.min !== undefined && g.min !== null && !(expr > Number(g.min))) return false;
  const m = Number(g.m);
  switch (g.op) {
    case '<': return expr < m;
    case '<=': return expr <= m;
    case '>': return expr > m;
    case '>=': return expr >= m;
    default: return false;
  }
}
function evalGap(gap) {
  if (gap === null || gap === undefined) return true;
  if (Array.isArray(gap)) {
    if (gap.length === 0) return true;
    for (let i = 0; i < gap.length; i++) if (evalGapObj(gap[i])) return true;
    return false;
  }
  return evalGapObj(gap);
}

// ============================================================================
// 6. 运行态（run）与事件桥
// ============================================================================
function freshRun(idx, attemptId) {
  const ch = CHAPTERS[idx] || {};
  const seg = ch.segment || {};
  return {
    chapterIndex: idx, attemptId,
    startS: seg.startS != null ? Number(seg.startS) : 0,
    endS: seg.endS != null ? Number(seg.endS) : 5000,
    storyClock: engine ? engine.clock : 0,
    railHit: 0, scrapes: 0, scrapeSec: 0, nitroUsed: false, kaiReveal: false,
    contactTimer: 0, contactHadHit: false, contactFired: null,
    prevRailHit: 0, prevNitroActive: false, prevNitroLock: false, prevRailContact: false, prevPos: 3,
    fired: new Set(),
    passCount: Object.create(null),
    lastRailHitClock: null,
    openingDone: false,
    budgetUsed: 0,
    silence: false, silenceTimer: 0, silenceText: '',
    finishReceived: false, finishEv: null, outcome: null,
    voidReason: null, yinPredOutcome: null,
    choiceActive: null,
    epitaphChoice: null,
  };
}

function clearGameKeys() {
  const g = api();
  const keys = g && g.keys;
  if (!keys) return;
  try { for (const k in keys) keys[k] = false; } catch (err) { /* ignore */ }
}
function apiSetStoryPaused(v) {
  const g = api();
  if (g && typeof g.setStoryPaused === 'function') {
    try { g.setStoryPaused(!!v); } catch (err) { /* ignore */ }
  }
}
function apiSetStoryChapterEnded(v) {
  const g = api();
  if (g && typeof g.setStoryChapterEnded === 'function') {
    try { g.setStoryChapterEnded(!!v); } catch (err) { /* ignore */ }
  }
}

// ============================================================================
// 7. 无线电队列引擎（contract §4.6 / §2.5）
// ============================================================================
function radioList() {
  const ch = currentChapter();
  return (ch && Array.isArray(ch.radios)) ? ch.radios : [];
}
function idxOfEntry(entry) {
  const list = radioList();
  const i = list.indexOf(entry);
  return i >= 0 ? i : 0;
}
function triggerKey(entry) { return entry.onceKey || entry.id; }
function isFired(entry) {
  const run = engine && engine.run;
  return !!(run && run.fired.has(triggerKey(entry)));
}
function entrySpeakerKey(entry) { return entry.who || 'narrator'; }
function speakerDisplayName(entry, text) {
  if (entry.who === 'narrator' || entry.who === 'pa') {
    if (entry.who === 'pa') return '机台';
    if (typeof text === 'string' && text.indexOf('机台：') === 0) return '机台';
    return (CHARACTERS && CHARACTERS.narrator && CHARACTERS.narrator.name) || '旁白';
  }
  const info = CHARACTERS && CHARACTERS[entry.who];
  return (info && info.name) || FALLBACK_NAMES[entry.who] || entry.who || '旁白';
}
function speakerPortraitPath(who) {
  if (!who) return null;
  const info = CHARACTERS && CHARACTERS[who];
  if (info && info.portrait) return info.portrait;
  if (SPEAKER_CHARACTERS.includes(who)) return FALLBACK_PORTRAITS[who] || null;
  return null;
}

function clearRadioAll() {
  radio.current = null;
  radio.queue.length = 0;
  radio.highQueue.length = 0;
  radio.chainRemainder.length = 0;
  radio.bucket = null;
  radio.played.length = 0;
  radio.log.length = 0;
  radio.dropped = 0;
  radio.playedCount = 0;
  radio.lastEndClock = -1e9;
  radio.lastStartClock = -1e9;
  radio.speakerEnd = Object.create(null);
  radio.lastBatchId = null;
  radio.batchSeq = 0;
  radio.seq = 0;
  hideRadioBar();
}
function radioIdle() {
  return !radio.current && radio.queue.length === 0 && radio.highQueue.length === 0 &&
    radio.chainRemainder.length === 0 && !radio.bucket;
}

function hideRadioBar() {
  const bar = $('radio-bar');
  if (!bar || !bar.classList) return;
  bar.classList.remove('show', 'high', 'mustplay', 'no-avatar');
}
function showRadioBar(cur) {
  const bar = $('radio-bar');
  if (!bar || !bar.classList) return;
  bar.classList.add('show');
  bar.classList.toggle('high', cur.priority === 'high');
  bar.classList.toggle('mustplay', !!cur.mustPlay || !!cur.entry.chainGroup);
  const isNarr = cur.who === 'narrator' || cur.who === 'pa';
  const portrait = isNarr ? null : speakerPortraitPath(cur.who);
  bar.classList.toggle('no-avatar', !portrait);
  setText('radio-speaker', cur.speaker);
  setText('radio-text', cur.text);
  const av = $('radio-avatar');
  if (av) {
    if (portrait) { av.setAttribute('src', portrait); av.alt = cur.speaker || ''; }
    else { av.removeAttribute('src'); av.alt = ''; }
  }
}

// ---- 触发 → pending 条目 ----
function buildPendingItem(entry, extra) {
  const run = engine && engine.run;
  const item = Object.assign({ entry, idx: idxOfEntry(entry) }, extra || {});
  if (entry.chainGroup) {
    const list = radioList();
    const tails = [];
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e && e !== entry && e.chainGroup === entry.chainGroup && Number(e.chainPos) > 1) tails.push({ e, idx: i });
    }
    tails.sort((a, b) => Number(a.e.chainPos) - Number(b.e.chainPos));
    item.chain = [entry].concat(tails.map((t) => t.e));
    if (entry.chainGroup === 'kaiReveal' && Number(entry.chainPos) === 1 && run) run.kaiReveal = true;
  }
  if (entry.id === '4-18K' && run) run.kaiReveal = true;
  return item;
}
function fireEntry(entry, pending, opts) {
  const run = engine && engine.run;
  if (!entry || !run) return false;
  if (Number(entry.chainPos) > 1) return false;
  const o = opts || {};
  if (o.countKey) {
    if (run.fired.has(o.countKey)) return false;
    run.fired.add(o.countKey);
  } else {
    const key = triggerKey(entry);
    if (run.fired.has(key)) return false;
    run.fired.add(key);
  }
  pending.push(buildPendingItem(entry, o.itemExtra));
  return true;
}
function collectTrigger(triggerName, pending) {
  const list = radioList();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.trigger !== triggerName) continue;
    if (Number(e.chainPos) > 1) continue;
    if (isFired(e)) continue;
    if (!evalCond(e.cond)) continue;
    fireEntry(e, pending);
  }
}

function itemRank(item) {
  const e = item.entry || (item.chain && item.chain[0]) || {};
  const pr = item.chain ? (item.chain[0] && item.chain[0].priority) : e.priority;
  return PRIO_RANK[pr] !== undefined ? PRIO_RANK[pr] : 1;
}
function itemOrder(item) {
  if (item.idx !== undefined && item.idx !== null) return item.idx;
  return item.entry ? idxOfEntry(item.entry) : 0;
}
function itemIsMustPlay(item) {
  if (!item) return false;
  if (item.chain && item.chain.length) return true;
  if (item.isChainTail) return true;
  if (item.entry && (item.entry.mustPlay || item.entry.chainGroup)) return true;
  return false;
}

function speakerOk(item, clock) {
  const entry = item.entry || (item.chain && item.chain[0]);
  if (!entry) return true;
  // high 为立即插播（选项回应紧随其后 / 结算批不漏账 / 机台分段与预警），不参与同角色 3.5s 冷却
  if ((entry.priority || 'normal') === 'high') return true;
  if (itemIsMustPlay(item)) return true;
  if (item.batchId != null && item.batchId === radio.lastBatchId) return true;
  const key = entrySpeakerKey(entry);
  const last = radio.speakerEnd[key];
  if (last === undefined) return true;
  return (clock - last) >= RADIO_RULES.SPEAKER_COOLDOWN;
}

function flushBucketItem(it) {
  if (!it || !it.entry) return;
  enqueueRegular(it);
  if (Array.isArray(it.companions)) {
    for (let i = 0; i < it.companions.length; i++) enqueueRegular(it.companions[i]);
  }
}
function addReaction(item) {
  const clock = engine.clock;
  if (radio.bucket && (clock - radio.bucket.startClock) < RADIO_RULES.REACTION_BUCKET) {
    if (itemRank(item) <= itemRank(radio.bucket.item)) radio.bucket.item = item;
    return;
  }
  if (radio.bucket) {
    const old = radio.bucket.item;
    radio.bucket = null;
    flushBucketItem(old);
  }
  radio.bucket = { item, startClock: clock };
}

function enqueueRegular(item) {
  const entry = item && item.entry;
  if (!entry) return;
  const run = engine && engine.run;
  const clock = engine.clock;
  if (run && run.silence && !itemIsMustPlay(item)) { radio.dropped++; return; }
  const pr = entry.priority || 'normal';
  if (pr === 'low' && !entry.trailing && !item.batch) {
    const sinceEnd = radio.lastEndClock < -1e8 ? Infinity : (clock - radio.lastEndClock);
    if (!(radio.queue.length === 0 && sinceEnd >= RADIO_RULES.LOW_INDEP_MIN_END)) { radio.dropped++; return; }
  }
  if (!item.batch && radio.queue.length >= RADIO_RULES.QUEUE_MAX) {
    let oldest = 0;
    for (let i = 1; i < radio.queue.length; i++) {
      if (radio.queue[i].seq < radio.queue[oldest].seq) oldest = i;
    }
    radio.queue.splice(oldest, 1);
    radio.dropped++;
  }
  if (item.batch && radio.queue.length >= 8) { radio.queue.shift(); radio.dropped++; }
  radio.queue.push({
    entry,
    enqueuedClock: item.enqueuedClock != null ? item.enqueuedClock : clock,
    seq: ++radio.seq,
    batch: !!item.batch,
    batchId: item.batchId != null ? item.batchId : null,
  });
}

function dispatchPending(pending, opts) {
  if (!pending || !pending.length) return;
  const run = engine && engine.run;
  const batch = !!(opts && opts.batch);
  const batchId = ++radio.batchSeq;
  const decorated = pending.map((item, i) => ({
    item, i, rank: itemRank(item), order: itemOrder(item),
  }));
  decorated.sort((a, b) => (a.rank - b.rank) || (a.order - b.order) || (a.i - b.i));
  // 反应类 trailing 尾随补充句（如 0-13 随 0-12）与同帧主句成对，不参与反应桶优先级淘汰
  const consumed = new Set();
  for (let k = 0; k < decorated.length; k++) {
    const item = decorated[k].item;
    const entry = item.entry;
    if (!entry || entry.trailing !== true || !REACTION_TRIGGERS[entry.trigger]) continue;
    consumed.add(item);
    for (let j = 0; j < k; j++) {
      const main = decorated[j].item;
      if (!main || consumed.has(main) || main.__hasTrail) continue;
      const me = main.entry || (main.chain && main.chain[0]);
      if (me && me.trigger === entry.trigger) {
        main.__hasTrail = true;
        main.__companions = main.__companions || [];
        main.__companions.push(item);
        break;
      }
    }
  }
  for (let k = 0; k < decorated.length; k++) {
    const item = decorated[k].item;
    if (consumed.has(item)) continue;
    const entry = item.entry || (item.chain && item.chain[0]);
    if (!entry) continue;
    const isChainBlock = !!(item.chain && item.chain.length);
    const isMust = isChainBlock || itemIsMustPlay(item);
    const pr = entry.priority || 'normal';
    const itemBatch = batch || !!item.batch;
    const itemBatchId = batchId;
    if (run && run.silence && !isMust) { radio.dropped++; continue; }
    if (isChainBlock) {
      radio.highQueue.push({ chain: item.chain.slice(), batchId: itemBatchId, batch: itemBatch, seq: ++radio.seq });
      continue;
    }
    if (pr === 'high') {
      radio.highQueue.push({ entry, batchId: itemBatchId, batch: itemBatch, seq: ++radio.seq });
      continue;
    }
    if (REACTION_TRIGGERS[entry.trigger]) {
      const comps = (item.__companions || []).map((c) => ({ entry: c.entry, batchId: itemBatchId, batch: itemBatch }));
      addReaction({ entry, batchId: itemBatchId, batch: itemBatch, companions: comps });
      continue;
    }
    enqueueRegular({ entry, batchId: itemBatchId, batch: itemBatch, enqueuedClock: engine.clock });
  }
}

function startRadioItem(entry, meta) {
  if (!entry) return null;
  const m = meta || {};
  const clock = engine.clock;
  const run = engine && engine.run;
  let text = fmtText(entry.text, fmtCtx());
  const who = entry.who || 'narrator';
  const speaker = speakerDisplayName(entry, text);
  // 机台播报统一以 speaker 标签显示「机台」，正文去掉重复的「机台：」前缀
  if (speaker === '机台' && typeof text === 'string') text = text.replace(/^机台[：:]\s*/, '');
  const dur = clamp(1.5 + 0.11 * visibleLen(text), 2.2, 5.8);
  const priority = entry.priority || 'normal';
  const isChain = !!m.isChainTail;
  const mustPlay = !!(entry.mustPlay || entry.chainGroup || isChain || m.mustPlay);
  const cur = {
    entry, text, who, speaker,
    startClock: clock, dur, priority, mustPlay, isChain,
    batchId: m.batchId != null ? m.batchId : null,
    batch: !!m.batch,
  };
  radio.current = cur;
  radio.lastStartClock = clock;
  radio.played.push(entry.id);
  radio.log.push(entry.id);
  radio.playedCount++;
  if (run) {
    const budgetApplies = !mustPlay && !cur.batch && (priority === 'normal' || priority === 'low');
    if (budgetApplies) run.budgetUsed = (Number(run.budgetUsed) || 0) + 1;
  }
  showRadioBar(cur);
  if (entry.choice && run && engine.phase === 'racing') startRaceChoice(entry, text);
  return cur;
}

function finishCurrent(clock) {
  const cur = radio.current;
  if (!cur) return;
  radio.current = null;
  radio.lastEndClock = clock;
  radio.speakerEnd[cur.who] = clock;
  radio.lastBatchId = cur.batchId;
  const run = engine && engine.run;
  if (run && cur.entry.trigger === 'start' && cur.priority !== 'low' && !cur.entry.trailing) run.openingDone = true;
  hideRadioBar();
}
function interruptCurrent(clock) {
  const cur = radio.current;
  if (!cur) return;
  radio.current = null;
  radio.lastEndClock = clock;
  radio.speakerEnd[cur.who] = clock;
  radio.lastBatchId = cur.batchId;
  hideRadioBar();
}

function highFrontPlayable(clock) {
  if (!radio.highQueue.length) return false;
  const it = radio.highQueue[0];
  if (!it) return false;
  const run = engine && engine.run;
  if (run && run.silence && !itemIsMustPlay(it)) return false;
  if (!speakerOk(it, clock)) return false;
  if (clock - radio.lastStartClock < RADIO_RULES.MIN_GAP_HIGH) return false;
  return true;
}
function startFromHighQueue() {
  const item = radio.highQueue.shift();
  if (!item) return;
  if (item.chain && item.chain.length) {
    const first = item.chain[0];
    const rest = item.chain.slice(1);
    startRadioItem(first, { batchId: item.batchId, batch: item.batch, mustPlay: true });
    if (rest.length) {
      const tailItems = rest.map((e) => ({ entry: e, isChainTail: true, batchId: item.batchId, batch: item.batch }));
      radio.chainRemainder = tailItems.concat(radio.chainRemainder);
    }
  } else {
    startRadioItem(item.entry, { batchId: item.batchId, batch: item.batch });
  }
}

function pumpRadio() {
  if (!engine) return;
  const phase = engine.phase;
  if (phase !== 'racing' && phase !== 'settlement') return;
  const run = engine.run;
  if (!run) return;
  const clock = engine.clock;
  const g = api();
  const st = (g && g.state) || {};
  const racing = phase === 'racing';
  const timeOk = !racing || (Number(st.time) || 0) >= RADIO_RULES.START_MIN_TIME;

  // 1) must-play 链尾最高优先
  if (radio.chainRemainder.length) {
    if (radio.current) return;
    if (clock - radio.lastEndClock < RADIO_RULES.END_COOLDOWN) return;
    while (radio.chainRemainder.length) {
      const tail = radio.chainRemainder.shift();
      if (tail.entry.cond !== undefined && !evalCond(tail.entry.cond)) continue;
      startRadioItem(tail.entry, { isChainTail: true, batchId: tail.batchId, batch: tail.batch });
      return;
    }
  }

  // 2) 当前有条目：high 可在已显示 ≥0.8s 时打断 normal/low（不打断 high / must-play）
  if (radio.current) {
    const cur = radio.current;
    const interruptible = (cur.priority === 'normal' || cur.priority === 'low') && !cur.mustPlay && !cur.isChain;
    if (!interruptible) return;
    if ((clock - cur.startClock) < RADIO_RULES.HIGH_INTERRUPT_MIN) return;
    if (!highFrontPlayable(clock)) return;
    interruptCurrent(clock);
    startFromHighQueue();
    return;
  }

  if (clock - radio.lastEndClock < RADIO_RULES.END_COOLDOWN) return;

  // 3) high 队列（FIFO）
  if (radio.highQueue.length) {
    if (highFrontPlayable(clock)) startFromHighQueue();
    return;
  }

  // 4) normal / low 等待队列
  if (run.silence) return;
  if (run.choiceActive) return;       // 选项条激活期间暂缓 normal/low
  if (!timeOk) return;
  while (radio.queue.length) {
    let bestI = -1, bestRank = 99, bestSeq = Infinity;
    for (let i = 0; i < radio.queue.length; i++) {
      const it = radio.queue[i];
      const rank = it.entry.priority === 'low' ? 2 : 1;
      if (rank < bestRank || (rank === bestRank && it.seq < bestSeq)) { bestRank = rank; bestSeq = it.seq; bestI = i; }
    }
    if (bestI < 0) break;
    const it = radio.queue[bestI];
    const budgetApplies = !it.batch && !itemIsMustPlay(it) && (it.entry.priority === 'normal' || it.entry.priority === 'low');
    if (budgetApplies && (Number(run.budgetUsed) || 0) >= RADIO_RULES.BUDGET_MAX) {
      radio.queue.splice(bestI, 1); radio.dropped++; continue;
    }
    if (!speakerOk(it, clock)) return;
    if ((clock - radio.lastStartClock) < RADIO_RULES.MIN_GAP_NORMAL) return;
    radio.queue.splice(bestI, 1);
    startRadioItem(it.entry, { batchId: it.batchId, batch: it.batch });
    return;
  }
}

function updateRadio(dt) {
  if (!engine || !engine.run) return;
  const clock = engine.clock;
  if (radio.current && (clock - radio.current.startClock) >= radio.current.dur) {
    finishCurrent(clock);
  }
  // 反应桶到期 → 入常规队列（尾随补充句与主句成对入队）
  if (radio.bucket && (clock - radio.bucket.startClock) >= RADIO_RULES.REACTION_BUCKET) {
    const it = radio.bucket.item;
    radio.bucket = null;
    flushBucketItem(it);
  }
  // low 排队超过 4s 弃（trailing 尾随句与其同帧主句成对：主句正在播时不计等待，主句播完后 4s 内未起播才弃）
  for (let i = radio.queue.length - 1; i >= 0; i--) {
    const it = radio.queue[i];
    if (it.entry.priority !== 'low' || it.batch) continue;
    let waited = clock - it.enqueuedClock;
    if (it.entry.trailing && radio.current && it.batchId != null && radio.current.batchId === it.batchId) waited = 0;
    if (waited > RADIO_RULES.LOW_WAIT_MAX) {
      radio.queue.splice(i, 1);
      radio.dropped++;
    }
  }
  pumpRadio();
}

// 赛中非阻断选项条（4 秒，累计 dt）
function startRaceChoice(entry, text) {
  const run = engine && engine.run;
  if (!run) return;
  const choice = entry.choice || {};
  const timeoutSec = Number(choice.timeoutSec) > 0 ? Number(choice.timeoutSec) : RADIO_RULES.CHOICE_TIMEOUT_DEFAULT;
  run.choiceActive = { entry, choice, timeLeft: timeoutSec, total: timeoutSec };
  setText('choice-question', text || '');
  const box = $('choice-buttons');
  if (box) {
    box.innerHTML = '';
    const opts = Array.isArray(choice.options) ? choice.options : [];
    for (let i = 0; i < opts.length; i++) {
      const opt = opts[i] || {};
      const b = createButton('choice-btn', { 'data-choice-value': opt.value != null ? opt.value : String(i) }, opt.label || String(opt.value));
      if (b && box.appendChild) box.appendChild(b);
    }
  }
  const fill = $('choice-timer-fill');
  if (fill && fill.style) fill.style.width = '100%';
  setShow('choice-strip', true);
}
function hideChoiceStrip() {
  setShow('choice-strip', false);
  clearBox('choice-buttons');
  setText('choice-question', '');
}
function tickRaceChoice(dt) {
  const run = engine && engine.run;
  if (!run || !run.choiceActive) return;
  const ca = run.choiceActive;
  ca.timeLeft -= dt;
  const pct = Math.max(0, Math.min(100, (ca.timeLeft / (ca.total || 1)) * 100));
  const fill = $('choice-timer-fill');
  if (fill && fill.style) fill.style.width = pct.toFixed(1) + '%';
  if (ca.timeLeft <= 0) resolveRaceChoice(null, true);
}
function chooseRaceOptionByIndex(idx) {
  const run = engine && engine.run;
  if (!run || !run.choiceActive) return false;
  const opts = Array.isArray(run.choiceActive.choice.options) ? run.choiceActive.choice.options : [];
  const opt = opts[idx];
  if (!opt) return false;
  resolveRaceChoice(opt.value, false);
  return true;
}
function chooseRaceOption(value) {
  const run = engine && engine.run;
  if (!run || !run.choiceActive) return false;
  resolveRaceChoice(value, false);
  return true;
}
function resolveRaceChoice(value, timeout) {
  const run = engine && engine.run;
  if (!run || !run.choiceActive) return false;
  const ca = run.choiceActive;
  run.choiceActive = null;
  hideChoiceStrip();
  let v;
  if (timeout) {
    v = (ca.choice.timeoutValue !== undefined && ca.choice.timeoutValue !== null) ? ca.choice.timeoutValue : T('timeout', '未答');
  } else {
    v = (value && typeof value === 'object') ? value.value : value;
  }
  if (ca.choice.var) setVar(ca.choice.var, v);
  // 同帧收集 trigger=choice 条目并按 priority + 表序分派
  if (engine.phase === 'racing' && !run.finishReceived) {
    const pending = [];
    collectTrigger('choice', pending);
    dispatchPending(pending, { batch: false });
  }
  return true;
}

// 触发扫描（非事件类：start / gate / place + 终章 4900 静默）
function scanTriggers(pending) {
  const run = engine && engine.run;
  if (!run) return;
  const g = api();
  const st = (g && g.state) || {};
  const ch = currentChapter();
  if (!ch) return;
  const list = radioList();
  const roadLen = curRoadLen();
  const time = Number(st.time) || 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e) continue;
    if (Number(e.chainPos) > 1) continue;
    const trig = e.trigger;
    if (trig === 'start') {
      if (isFired(e)) continue;
      const mt = e.minTime !== undefined ? Number(e.minTime) : RADIO_RULES.START_MIN_TIME;
      if (time < RADIO_RULES.START_MIN_TIME || time < mt) continue;
      if (!evalCond(e.cond)) continue;
      fireEntry(e, pending);
    } else if (trig === 'gate') {
      if (isFired(e)) continue;
      if (e.atS !== undefined && !(roadLen >= Number(e.atS))) continue;
      if (e.afterS !== undefined && !(roadLen >= Number(e.afterS))) continue;
      if (e.minTime !== undefined && !(time >= Number(e.minTime))) continue;
      if (e.needsOpeningDone && !run.openingDone) continue;
      const fallbackActive = (e.fallbackS !== undefined && roadLen >= Number(e.fallbackS));
      if (!fallbackActive && e.gap !== undefined && e.gap !== null) {
        if (!evalGap(e.gap)) continue;
      }
      if (!evalCond(e.cond)) continue;
      fireEntry(e, pending);
    } else if (trig === 'place') {
      if (isFired(e)) continue;
      const wantPos = e.placePos !== undefined ? Number(e.placePos) : 1;
      if (livePos() !== wantPos) continue;
      if (e.atS !== undefined && !(roadLen >= Number(e.atS))) continue;
      if (e.afterS !== undefined && !(roadLen >= Number(e.afterS))) continue;
      if (e.gap !== undefined && e.gap !== null && !evalGap(e.gap)) continue;
      if (!evalCond(e.cond)) continue;
      fireEntry(e, pending);
    }
  }
  // ch4：roadLen ≥ atS 且 pos 条件首次同时成立 → 进入无线电静默
  if (ch.silence && !run.silence) {
    const s = ch.silence;
    const atS = s.atS !== undefined ? Number(s.atS) : 4900;
    if (roadLen >= atS && evalCond(s.cond)) enterSilence(s);
  }
}

function enterSilence(s) {
  const run = engine && engine.run;
  if (!run) return;
  run.silence = true;
  run.silenceTimer = Number(s.duration) > 0 ? Number(s.duration) : 2.5;
  const rawLines = Array.isArray(s.lines) ? s.lines : (s.text ? [s.text] : []);
  const parts = rawLines.map((ln) => {
    if (ln && typeof ln === 'object') return fmtText(ln.text, fmtCtx());
    return fmtText(String(ln), fmtCtx());
  }).filter(Boolean);
  run.silenceText = parts.join('\n');
  setText('silence-card-text', run.silenceText);
  setShow('silence-card', true);
  // 静默期仅 must-play 可播：打断当前非 must-play 条目
  if (radio.current && !radio.current.mustPlay && !radio.current.isChain) {
    interruptCurrent(engine.clock);
  }
}
function hideSilenceCard() { setShow('silence-card', false); }

// 事件处理：split / overtake / overtaken / railHit / finish
function handleSplitEvent(ev, pending) {
  const idx = ev ? Number(ev.index) : NaN;
  if (!(idx >= 0 && idx <= 2)) return;
  const trig = idx === 0 ? 'split25' : idx === 1 ? 'split50' : 'split75';
  collectTrigger(trig, pending);
  if (idx === 2) collectTrigger('split75_prelude', pending);
}

function handlePassEvent(type, ev, pending) {
  const run = engine && engine.run;
  if (!run) return;
  const aiIdx = ev ? ev.aiIndex : undefined;
  const anyKey = type + ':any';
  run.passCount[anyKey] = (run.passCount[anyKey] || 0) + 1;
  if (aiIdx !== undefined && aiIdx !== null) {
    const k = type + ':' + Number(aiIdx);
    run.passCount[k] = (run.passCount[k] || 0) + 1;
  }
  const list = radioList();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.trigger !== type) continue;
    if (Number(e.chainPos) > 1) continue;
    if (isFired(e)) continue;
    const isAny = (e.targetAi === undefined || e.targetAi === null || e.targetAi === 'any');
    let count;
    if (isAny) count = run.passCount[anyKey];
    else {
      if (Number(e.targetAi) !== Number(aiIdx)) continue;
      count = run.passCount[type + ':' + Number(e.targetAi)] || 0;
    }
    const po = (e.passOrdinal === undefined || e.passOrdinal === null) ? 1 : Number(e.passOrdinal);
    if (po <= 1) { if (count !== 1) continue; }
    else if (count < po) continue;
    if (!evalCond(e.cond)) continue;
    fireEntry(e, pending);
  }
}

function handleRailEvent(ev, pending) {
  const run = engine && engine.run;
  if (!run) return;
  const count = Number(ev && ev.count);
  if (!isFinite(count)) return;
  run.railHit = Math.max(Number(run.railHit) || 0, count);
  const s = (ev && ev.s !== undefined) ? Number(ev.s) : curRoadLen();
  const clock = engine.clock;
  const prevT = run.lastRailHitClock;
  const within = (prevT !== null && prevT !== undefined && (clock - prevT) <= RADIO_RULES.RAIL_MERGE_WINDOW);
  run.lastRailHitClock = clock;
  if (within) {
    // 移除仍在等待未起播的 mergeRail 条目（不堆叠、不打断已起播句）
    radio.queue = radio.queue.filter((it) => !(it.entry && it.entry.mergeRail === true));
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      if (p && p.entry && p.entry.trigger === 'rail' && p.entry.mergeRail === true) pending.splice(i, 1);
    }
  }
  const list = radioList();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.trigger !== 'rail') continue;
    if (Number(e.chainPos) > 1) continue;
    if (e.railMin !== undefined && count < Number(e.railMin)) continue;
    if (e.railMax !== undefined && count > Number(e.railMax)) continue;
    if (e.belowS !== undefined && !(s < Number(e.belowS))) continue;
    if (e.atOrAboveS !== undefined && !(s >= Number(e.atOrAboveS))) continue;
    if (!evalCond(e.cond)) continue;
    fireEntry(e, pending, { countKey: 'rail:' + count + ':' + triggerKey(e) });
  }
}

// 贴墙 / final（接触类，每次接触一次；带显式共享 onceKey 的条目按趟一次）
function evalContactEntries(pending) {
  const run = engine && engine.run;
  const g = api();
  const st = (g && g.state) || {};
  if (!run || !st.railContact) return;
  const list = radioList();
  const roadLen = curRoadLen();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e) continue;
    if (e.trigger !== 'railContact' && e.trigger !== 'final') continue;
    if (Number(e.chainPos) > 1) continue;
    const isFinal = e.trigger === 'final';
    const needNoHit = isFinal ? true : !!e.noRailHit;
    if (needNoHit && run.contactHadHit) continue;
    const sec = e.contactSec !== undefined ? Number(e.contactSec) : 0;
    if ((Number(run.contactTimer) || 0) < sec) continue;
    if (e.afterS !== undefined && roadLen < Number(e.afterS)) continue;
    const explicitOnce = !!(e.onceKey && e.onceKey !== e.id);
    const key = explicitOnce ? e.onceKey : e.id;
    if (explicitOnce) {
      if (run.fired.has(key)) continue;
    } else {
      if (!run.contactFired) run.contactFired = new Set();
      if (run.contactFired.has(key)) continue;
    }
    if (!evalCond(e.cond)) continue;
    if (explicitOnce) run.fired.add(key);
    else run.contactFired.add(key);
    pending.push(buildPendingItem(e, {}));
  }
}

// 指标同步（接触计时 / scrapes / scrapeSec / nitro / railHit）
function updateMetrics(dt) {
  const run = engine && engine.run;
  if (!run) return;
  const g = api();
  const st = (g && g.state) || {};
  const pl = (g && g.player) || {};
  const rc = !!st.railContact;
  const railTotal = Number(st.railHit) || 0;
  const railInc = railTotal > (Number(run.prevRailHit) || 0);
  if (rc && !run.prevRailContact) {
    run.contactHadHit = railInc;
    run.contactTimer = 0;
    run.contactFired = new Set();
    run.scrapes = (Number(run.scrapes) || 0) + 1;
  } else if (rc && railInc) {
    run.contactHadHit = true;
  }
  if (rc) {
    run.contactTimer = (Number(run.contactTimer) || 0) + dt;
    run.scrapeSec = (Number(run.scrapeSec) || 0) + dt;
  } else {
    run.contactTimer = 0;
    run.contactFired = null;
  }
  run.prevRailContact = rc;
  if (pl.nitroActive) run.nitroUsed = true;
  run.prevNitroActive = !!pl.nitroActive;
  run.prevNitroLock = !!pl.nitroLock;
  run.prevRailHit = railTotal;
  run.railHit = Math.max(Number(run.railHit) || 0, railTotal);
  run.prevPos = st.pos !== undefined ? st.pos : run.prevPos;
}

function snapshotEdges(dt, pending) {
  const run = engine && engine.run;
  if (!run) return;
  const g = api();
  const pl = (g && g.player) || {};
  const wasNitro = !!run.prevNitroActive;
  const wasLock = !!run.prevNitroLock;
  updateMetrics(dt);
  const nowNitro = !!pl.nitroActive;
  const nowLock = !!pl.nitroLock;
  if (nowNitro && !wasNitro) collectTrigger('nitro', pending);
  if (nowLock && !wasLock) collectTrigger('nitroLock', pending);
  evalContactEntries(pending);
}

// 账本采样与目标判定（finish 帧，顺序强制）
function sampleLedger() {
  const run = engine && engine.run;
  if (!run) return;
  const g = api();
  const st = (g && g.state) || {};
  const idx = engine.chapterIndex;
  const L = save.ledger;
  run.railHit = Math.max(Number(run.railHit) || 0, Number(st.railHit) || 0);
  L.railHits = (Number(L.railHits) || 0) + run.railHit;
  L.scrapes = (Number(L.scrapes) || 0) + run.scrapes;
  L.scrapeSec = (Number(L.scrapeSec) || 0) + run.scrapeSec;
  L.perChapter = normArray5(L.perChapter, 0).map((v) => Number(v) || 0);
  L.perChapter[idx] = (L.perChapter[idx] || 0) + run.railHit;
  if (idx <= 3 && run.nitroUsed && L.nitro === null) L.nitro = idx;
  if (!Array.isArray(L.cleanChapters)) L.cleanChapters = [];
  const cid = (CHAPTERS[idx] && CHAPTERS[idx].id) || ('ch' + idx);
  if (L.perChapter[idx] === 0) addUnique(L.cleanChapters, cid);
  else L.cleanChapters = L.cleanChapters.filter((c) => c !== cid);
}

function computeOutcome() {
  const run = engine && engine.run;
  if (!run) return null;
  const g = api();
  const st = (g && g.state) || {};
  const ais = Array.isArray(g && g.aiCars) ? g.aiCars : [];
  const idx = engine.chapterIndex;
  const ch = CHAPTERS[idx] || {};
  const goalType = ch.goal ? ch.goal.type : null;
  const pos = Number(st.pos) || 3;
  const finishTime = Number(st.finishTime) || 0;
  const sp = Array.isArray(st.splits) ? st.splits : [0, 0, 0];
  const splits = [Number(sp[0]) || 0, Number(sp[1]) || 0, Number(sp[2]) || 0];
  const outcome = {
    pos, finishTime, splits, railHit: run.railHit, scrapes: run.scrapes, nitroUsed: run.nitroUsed,
    goalType, win: true,
  };
  if (goalType === 'arrive') {
    outcome.win = true;
  } else if (goalType === 'beat_kai') {
    const a0 = ais[0];
    const beatKai = !!(a0 && a0.z > -2500 && !a0.finished);
    outcome.beatKai = beatKai;
    outcome.win = beatKai;
    if (save.kai) save.kai.beat_kai = beatKai;
  } else if (goalType === 'beat_lan') {
    const a2 = ais[2];
    const beatLan = !(a2 && a2.finished && Number(a2.finishTime) < finishTime);
    outcome.beatLan = beatLan;
    outcome.win = beatLan;
    if (save.lan) save.lan.beat_lan = beatLan;
    const a3 = ais[3];
    const pred = ch.predYin != null ? Number(ch.predYin) : 57.5;
    const tol = ch.thresholdTol != null ? Number(ch.thresholdTol) : 0.5;
    let ypo;
    if (!a3 || a3.finished === false) ypo = 'unfinished';
    else if (Math.abs((Number(a3.finishTime) || 0) - pred) > tol) ypo = 'inputChanged';
    else ypo = 'withinTol';
    run.yinPredOutcome = ypo;
    outcome.yinPredOutcome = ypo;
  } else if (goalType === 'yin_proved') {
    const deal = (save.yin && save.yin.yin_deal) || '未定';
    const isAccept = deal === '接受' || deal === '假意接受';
    let proved;
    if (isAccept) {
      const th = (ch.thresholds && typeof ch.thresholds === 'object') ? ch.thresholds : {};
      const t25 = th.t25 != null ? Number(th.t25) : 26.0;
      const t50 = th.t50 != null ? Number(th.t50) : 50.0;
      const t75 = th.t75 != null ? Number(th.t75) : 68.1;
      const tfin = th.finish != null ? Number(th.finish) : 88.0;
      proved = splits[0] > 0 && splits[1] > 0 && splits[2] > 0 &&
        splits[0] <= t25 && splits[1] <= t50 && splits[2] <= t75 &&
        finishTime > 0 && finishTime <= tfin;
    } else {
      proved = pos === 1; // 当场拒绝 / 未定兜底
    }
    const reveal = isAccept ? (proved ? 'full' : 'partial') : (proved ? 'full' : 'none');
    outcome.yinProved = proved;
    outcome.yinReveal = reveal;
    outcome.win = proved;
    if (save.yin) {
      save.yin.yin_proved = proved;
      save.yin.yin_reveal = reveal;
    }
  } else if (goalType === 'champion') {
    outcome.champion = pos === 1;
    outcome.nameAsked = !!(save.ask && save.ask.name_asked === true);
    outcome.epitaphMode = outcome.nameAsked ? 'A-only' : (pos === 1 ? 'ABC' : 'none');
    outcome.win = true;
  } else {
    outcome.win = true;
  }
  run.outcome = outcome;
  return outcome;
}

function handleFinishEvent(ev, dt, pending) {
  const run = engine && engine.run;
  if (!run || run.finishReceived) return;
  const g = api();
  const st = (g && g.state) || {};
  updateMetrics(dt);
  run.railHit = Math.max(Number(run.railHit) || 0, Number(st.railHit) || 0);
  sampleLedger();
  computeOutcome();
  // 解除 ch4 静默
  if (run.silence) {
    run.silence = false;
    run.silenceTimer = 0;
    hideSilenceCard();
  }
  // 选项条清理
  if (run.choiceActive) {
    run.choiceActive = null;
    hideChoiceStrip();
  }
  // 清空冲线前残留的 normal/low 等待队列与反应桶（保留 must-play / high）
  radio.queue.length = 0;
  radio.bucket = null;
  // 收集 finish 条目（此时 ledger / outcome 已更新）
  const list = radioList();
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || e.trigger !== 'finish') continue;
    if (Number(e.chainPos) > 1) continue;
    if (isFired(e)) continue;
    if (!evalCond(e.cond)) continue;
    fireEntry(e, pending, { itemExtra: { batch: true } });
  }
  run.finishReceived = true;
  run.finishEv = ev ? { kind: ev.kind, endS: ev.endS, time: ev.time, finishTime: ev.finishTime, pos: ev.pos } : { kind: 'finish' };
  engine.phase = 'settlement';
  apiSetStoryPaused(true);
  hideGoal();
  hideChoiceStrip();
  hideSilenceCard();
}

function processRacingTick(dt) {
  const run = engine && engine.run;
  if (!run) return;
  const pending = [];
  const events = evq.splice(0, evq.length);
  for (let i = 0; i < events.length; i++) {
    if (run.finishReceived) break;
    const type = events[i].type;
    const p = events[i].payload || {};
    switch (type) {
      case 'raceStart': break;
      case 'split': handleSplitEvent(p, pending); break;
      case 'overtake': handlePassEvent('overtake', p, pending); break;
      case 'overtaken': handlePassEvent('overtaken', p, pending); break;
      case 'positionChange': break;
      case 'railHit': handleRailEvent(p, pending); break;
      case 'finish': handleFinishEvent(p, dt, pending); break;
      default: break;
    }
  }
  if (!run.finishReceived) {
    snapshotEdges(dt, pending);
    scanTriggers(pending);
    dispatchPending(pending, { batch: false });
    // 作废判定（到达帧优先：finishReceived 时不判）
    if (engine.phase === 'racing' && engine.run === run && !run.finishReceived) {
      const ch = currentChapter();
      const fr = (ch && ch.failRule) || {};
      const st = (api() && api().state) || {};
      const railMax = fr.railHitMax;
      const timeMax = fr.timeMax;
      if (railMax !== undefined && railMax !== null && (Number(st.railHit) || 0) >= Number(railMax)) {
        voidChapter('rail');
      } else if (timeMax !== undefined && timeMax !== null && (Number(st.time) || 0) > Number(timeMax)) {
        voidChapter('timeout');
      }
    }
  } else {
    // 到达/冲线帧：本帧 pending（含同帧 split 条目）+ finish 条目 → 结算批（同 batchId）
    dispatchPending(pending, { batch: true });
  }
}

// ============================================================================
// 8. 阻塞式 DOM 对话（赛前 / 赛后 / 作废 / 结局）
// ============================================================================
function makeScene(scene, fallbackId) {
  const s = scene || {};
  return {
    id: s.id || fallbackId || '',
    lines: Array.isArray(s.lines) ? s.lines : [],
    choice: s.choice || null,
    afterChoice: Array.isArray(s.afterChoice) ? s.afterChoice : [],
    optional: Array.isArray(s.optional) ? s.optional : [],
  };
}
function nextFiltered(list, from) {
  const arr = Array.isArray(list) ? list : [];
  for (let i = from; i < arr.length; i++) {
    const ln = arr[i];
    if (!ln) continue;
    if (evalCond(ln.cond)) return { line: ln, next: i + 1 };
  }
  return null;
}
function hideNextButton() { const nb = $('story-next'); if (nb) nb.hidden = true; }
function showNextButton() { const nb = $('story-next'); if (nb) nb.hidden = false; }
function storyHintText() {
  if (!dlg || !dlg.active) return '';
  if (dlg.mode === 'choice' || dlg.mode === 'confirm') {
    const n = Math.min(3, Math.max(1, (dlg.options || []).length));
    const keys = [];
    for (let i = 1; i <= n; i++) keys.push(i);
    return '点击选项或按 ' + keys.join(' / ') + ' 选择';
  }
  return '点击 / Enter / Space 继续';
}
function updateStoryHint() {
  const hint = $('story-hint');
  if (hint) hint.textContent = storyHintText();
}

function startScene(scene, opts) {
  const o = opts || {};
  const norm = makeScene(scene, o.id);
  dlg = {
    active: true,
    kind: o.kind || 'preRace',
    sceneId: norm.id || o.id || '',
    title: o.title || '',
    scene: norm,
    onComplete: typeof o.onComplete === 'function' ? o.onComplete : null,
    stage: 'lines',
    mainList: [],
    mainIdx: 0,
    mode: 'line',
    line: null,
    choice: null,
    options: [],
    confirm: null,
    pendingOption: null,
    sub: null,
    subStack: [],
    optionalUsed: new Set(),
  };
  setShow('chapter-card', false);
  setShow('story-layer', true);
  setText('story-scene-title', dlg.title || '');
  updateStoryHint();
  setText('story-next', T('continueLabel', '继续'));
  clearChoiceButtons();
  clearBox('story-optional');
  renderOptional();
  gotoStage('lines');
}
function startLinesScene(lines, opts) {
  startScene({ id: (opts && opts.id) || 'lines', lines: Array.isArray(lines) ? lines : [], choice: null, afterChoice: [], optional: [] }, opts);
}

function gotoStage(stage) {
  if (!dlg || !dlg.active) return;
  dlg.stage = stage;
  if (stage === 'lines') dlg.mainList = dlg.scene.lines.slice();
  else if (stage === 'afterChoice') dlg.mainList = dlg.scene.afterChoice.slice();
  dlg.mainIdx = 0;
  continueMain();
}
function continueMain() {
  if (!dlg || !dlg.active) return;
  const res = nextFiltered(dlg.mainList, dlg.mainIdx);
  if (res) {
    dlg.mainIdx = res.next;
    showLine(res.line, 'line');
    return;
  }
  const st = dlg.stage;
  if (st === 'lines') {
    const ch = dlg.scene.choice;
    if (ch && Array.isArray(ch.options) && ch.options.length) {
      if (ch.skipIfSet && ch.var && isVarSet(ch.var)) {
        gotoStage('afterChoice');
        return;
      }
      showChoice();
      return;
    }
    gotoStage('afterChoice');
    return;
  }
  if (st === 'preConfirmLines') { showConfirmChoices(); return; }
  if (st === 'optionLines' || st === 'confirmLines') { gotoStage('afterChoice'); return; }
  if (st === 'afterChoice') { finishScene(); return; }
}

function renderSpeakerPortrait(who) {
  const ch = CHARACTERS || {};
  const info = ch[who];
  const name = (info && info.name) || FALLBACK_NAMES[who] || who || '';
  setText('story-speaker', name);
  const img = $('story-portrait');
  if (!img) return;
  const portrait = speakerPortraitPath(who);
  if (portrait) {
    img.setAttribute('src', portrait);
    img.alt = name;
  } else {
    img.removeAttribute('src');
    img.alt = '';
  }
}
function updateStoryText() {
  if (!dlg || !dlg.line) return;
  const el = $('story-text');
  if (!el) return;
  const full = String(dlg.line.full || '');
  const n = Math.max(0, Math.min(full.length, Math.floor(dlg.line.shown || 0)));
  el.textContent = full.slice(0, n);
}
function showLine(rawLine, mode) {
  if (!rawLine) return;
  const who = rawLine.who || 'narrator';
  const full = fmtText(rawLine.text, fmtCtx());
  dlg.mode = mode;
  dlg.line = { who, full, shown: 0, raw: rawLine };
  renderSpeakerPortrait(who);
  updateStoryText();
  showNextButton();
  updateStoryHint();
}
function updateDialogTyping(dt) {
  if (!dlg || !dlg.active || !dlg.line) return;
  const ln = dlg.line;
  if (ln.shown < ln.full.length) {
    ln.shown = Math.min(ln.full.length, ln.shown + RADIO_RULES.TYPE_SPEED * dt);
    updateStoryText();
  }
}
function hideStoryLayer() {
  setShow('story-layer', false);
  clearChoiceButtons();
  clearBox('story-optional');
}
function clearDialog() {
  if (dlg) { dlg.active = false; dlg.onComplete = null; }
  dlg = null;
}
function clearChoiceButtons() {
  clearBox('story-choices');
  showNextButton();
  updateStoryHint();
}
function renderOptional() {
  const box = $('story-optional');
  if (!box) return;
  box.innerHTML = '';
  if (!dlg || !dlg.active) return;
  const items = Array.isArray(dlg.scene.optional) ? dlg.scene.optional : [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    if (!evalCond(item.cond)) continue;
    const kind = item.kind === 'ask' ? 'ask' : 'side';
    const used = dlg.optionalUsed.has(item.id);
    const b = createButton('story-ask-btn', { 'data-ask-id': item.id, 'data-kind': kind }, item.label || item.id);
    if (!b) continue;
    if (used) b.disabled = true;
    if (box.appendChild) box.appendChild(b);
  }
}

function advanceDialog() {
  if (!dlg || !dlg.active) return false;
  const p = engine.phase;
  if (p !== 'preRace' && p !== 'postRace' && p !== 'void' && p !== 'ending') return false;
  if (dlg.mode === 'subline') {
    if (dlg.line && dlg.line.shown < dlg.line.full.length) {
      dlg.line.shown = dlg.line.full.length;
      updateStoryText();
      return true;
    }
    continueSub();
    return true;
  }
  if (dlg.mode === 'choice' || dlg.mode === 'confirm') return false;
  if (dlg.mode === 'line') {
    if (dlg.line && dlg.line.shown < dlg.line.full.length) {
      dlg.line.shown = dlg.line.full.length;
      updateStoryText();
      return true;
    }
    continueMain();
    return true;
  }
  return false;
}

function renderChoiceButtons() {
  if (!dlg) return;
  const box = $('story-choices');
  if (box) {
    box.innerHTML = '';
    for (let i = 0; i < dlg.options.length; i++) {
      const opt = dlg.options[i] || {};
      const b = createButton('story-choice', { 'data-option-id': opt.id != null ? opt.id : String(i + 1), 'data-key': String(i + 1) }, opt.label || opt.id || ('选项 ' + (i + 1)));
      if (b && box.appendChild) box.appendChild(b);
    }
  }
  hideNextButton();
  updateStoryHint();
}
function showChoice() {
  const ch = dlg.scene.choice;
  dlg.mode = 'choice';
  dlg.choice = ch;
  dlg.options = ch.options.slice();
  dlg.confirm = null;
  renderChoiceButtons();
}
function renderConfirmButtons() {
  if (!dlg || !dlg.confirm) return;
  const c = dlg.confirm;
  dlg.options = [
    { id: c.yesId, label: c.yesLabel, __yes: true },
    { id: c.noId, label: c.noLabel, __no: true },
  ];
  const box = $('story-choices');
  if (box) {
    box.innerHTML = '';
    for (let i = 0; i < dlg.options.length; i++) {
      const it = dlg.options[i];
      const b = createButton('story-choice', { 'data-option-id': it.id, 'data-key': String(i + 1) }, it.label || '');
      if (b && box.appendChild) box.appendChild(b);
    }
  }
  hideNextButton();
  updateStoryHint();
}
function showConfirmChoices() {
  if (!dlg) return;
  const opt = dlg.pendingOption;
  if (!opt || !opt.confirm) { gotoStage('afterChoice'); return; }
  dlg.mode = 'confirm';
  dlg.confirm = opt.confirm;
  renderConfirmButtons();
}
function applyChoiceValue(ch, value) {
  if (!ch || !ch.var) return;
  setVar(ch.var, value);
}
function onDialogOption(opt) {
  if (!dlg || !dlg.active || !opt) return;
  clearChoiceButtons();
  const ch = dlg.scene.choice;
  if (opt.confirm && typeof opt.confirm === 'object') {
    dlg.pendingOption = opt;
    const list = [];
    if (opt.playerLine) list.push({ who: 'player', text: opt.playerLine });
    if (opt.confirm.warnText) list.push({ who: opt.confirm.warnSpeaker || 'narrator', text: opt.confirm.warnText });
    dlg.mainList = list;
    dlg.mainIdx = 0;
    dlg.stage = 'preConfirmLines';
    dlg.mode = 'line';
    continueMain();
    return;
  }
  if (ch) applyChoiceValue(ch, opt.value);
  const list = [];
  if (opt.playerLine) list.push({ who: 'player', text: opt.playerLine });
  if (Array.isArray(opt.lines)) for (let i = 0; i < opt.lines.length; i++) list.push(opt.lines[i]);
  dlg.mainList = list;
  dlg.mainIdx = 0;
  dlg.stage = 'optionLines';
  dlg.mode = 'line';
  continueMain();
}
function chooseConfirm(yes) {
  if (!dlg || !dlg.active) return;
  const opt = dlg.pendingOption;
  const c = dlg.confirm || (opt && opt.confirm);
  if (!c) return;
  const ch = dlg.scene.choice;
  if (ch) applyChoiceValue(ch, yes ? c.yesValue : c.noValue);
  clearChoiceButtons();
  const lines = yes ? (c.yesLines || []) : (c.noLines || []);
  dlg.mainList = lines.slice();
  dlg.mainIdx = 0;
  dlg.stage = 'confirmLines';
  dlg.mode = 'line';
  dlg.confirm = null;
  dlg.pendingOption = null;
  continueMain();
}
function selectDialogOptionById(id) {
  if (!dlg || !dlg.active) return false;
  if (dlg.mode === 'confirm' && dlg.confirm) {
    if (String(id) === String(dlg.confirm.yesId)) { chooseConfirm(true); return true; }
    if (String(id) === String(dlg.confirm.noId)) { chooseConfirm(false); return true; }
    return false;
  }
  if (dlg.mode !== 'choice') return false;
  const opt = dlg.options.find((o) => String(o.id) === String(id));
  if (!opt) return false;
  onDialogOption(opt);
  return true;
}
function selectDialogOptionByIndex(idx) {
  if (!dlg || !dlg.active) return false;
  if (dlg.mode === 'choice') {
    const opt = dlg.options[idx];
    if (!opt) return false;
    onDialogOption(opt);
    return true;
  }
  if (dlg.mode === 'confirm') {
    if (idx === 0) { chooseConfirm(true); return true; }
    if (idx === 1) { chooseConfirm(false); return true; }
  }
  return false;
}

// 可选追问 / 支线：即时插入子对话后回到原流程
function askOptional(id) {
  if (!dlg || !dlg.active) return false;
  const items = Array.isArray(dlg.scene.optional) ? dlg.scene.optional : [];
  const item = items.find((it) => it && String(it.id) === String(id));
  if (!item) return false;
  if (!evalCond(item.cond)) return false;
  if (dlg.optionalUsed.has(item.id)) return false;
  dlg.optionalUsed.add(item.id);
  if (item.kind === 'ask') {
    save.ask.asks = (Number(save.ask.asks) || 0) + 1;
    persistAskOnly(); // ⓪ 只即时提交 ask.asks；本趟结算字段仍等结算 DOM 关闭（§5.5）
  }
  renderOptional();
  const snap = {
    mode: dlg.mode,
    line: dlg.line ? { who: dlg.line.who, full: dlg.line.full, raw: dlg.line.raw } : null,
    subState: dlg.sub ? { list: dlg.sub.list.slice(), idx: dlg.sub.idx } : null,
    choiceOpt: dlg.pendingOption || null,
  };
  dlg.subStack.push(snap);
  clearBox('story-choices');
  showNextButton();
  dlg.sub = { list: Array.isArray(item.lines) ? item.lines.slice() : [], idx: 0 };
  const res = nextFiltered(dlg.sub.list, 0);
  if (res) {
    dlg.sub.idx = res.next;
    showLine(res.line, 'subline');
  } else {
    endSub();
  }
  return true;
}
function continueSub() {
  if (!dlg || !dlg.active) return;
  if (!dlg.sub) { endSub(); return; }
  const res = nextFiltered(dlg.sub.list, dlg.sub.idx);
  if (res) {
    dlg.sub.idx = res.next;
    showLine(res.line, 'subline');
    return;
  }
  endSub();
}
function restoreLine(snapshot) {
  if (!snapshot || !snapshot.line) return;
  dlg.line = { who: snapshot.line.who, full: snapshot.line.full, shown: snapshot.line.full.length, raw: snapshot.line.raw };
  renderSpeakerPortrait(snapshot.line.who);
  updateStoryText();
  updateStoryHint();
}
function endSub() {
  dlg.sub = null;
  const snap = dlg.subStack.pop();
  if (!snap) { finishScene(); return; }
  if (snap.mode === 'subline' && snap.subState) {
    dlg.sub = { list: snap.subState.list, idx: snap.subState.idx };
    dlg.mode = 'subline';
    restoreLine(snap);
    showNextButton();
    return;
  }
  if (snap.mode === 'choice' || snap.mode === 'confirm') {
    dlg.mode = snap.mode;
    restoreLine(snap);
    if (snap.mode === 'choice') {
      dlg.confirm = null;
      dlg.pendingOption = null;
      renderChoiceButtons();
    } else {
      dlg.pendingOption = snap.choiceOpt || dlg.pendingOption;
      renderConfirmButtons();
    }
    return;
  }
  dlg.mode = 'line';
  restoreLine(snap);
  showNextButton();
}

function finishScene() {
  const cb = dlg ? dlg.onComplete : null;
  if (dlg) { dlg.active = false; dlg.mode = 'done'; dlg.sub = null; dlg.subStack = []; dlg.onComplete = null; }
  hideStoryLayer();
  if (typeof cb === 'function') cb();
}

// ============================================================================
// 9. 章节流程：chapterCard → preRace → racing → settlement → postRace / ch4 → chapterCard
// ============================================================================
function updateGoalBudget() {
  const el = document.getElementById('story-goal-budget');
  if (!el) return;
  const ch = currentChapter();
  const fr = (ch && ch.failRule) || {};
  const max = Number(fr.railHitMax);
  if (!(max > 0)) { if (el.textContent) el.textContent = ''; if (el.className) el.className = ''; return; }
  const st = (api() && api().state) || {};
  const n = Number(st.railHit) || 0;
  const txt = '重撞 ' + n + ' / ' + max + (n >= max - 1 ? ' · 再撞就作废' : '');
  if (el.textContent !== txt) el.textContent = txt;
  const cls = n >= max - 1 ? 'warn' : '';
  if (el.className !== cls) el.className = cls;
}
function hideGoal() {
  setShow('story-goal', false);
  const b = document.getElementById('story-goal-budget');
  if (b) { b.textContent = ''; b.className = ''; }
}
function hideVoidCard() { setShow('story-void-card', false); setText('story-void-sub', ''); }
function hideOverlayAll() {
  const ov = $('overlay');
  if (ov && ov.classList) {
    ov.classList.remove('story-interactive', 'story-epitaph');
    if (ov.style) ov.style.display = 'none';
  }
  const ove = $('ov-epitaph');
  if (ove && ove.classList) ove.classList.remove('show');
  const cta = $('ov-cta');
  if (cta && cta.classList) cta.classList.remove('interactive');
}

function enterChapterCard(idx, opts) {
  if (!Array.isArray(CHAPTERS) || !CHAPTERS.length) { engine.phase = 'chapterCard'; return; }
  const keepDone = !!(opts && opts.keepDone);
  const ci = clamp(Number(idx) || 0, 0, CHAPTERS.length - 1);
  engine.chapterIndex = ci;
  const ch = CHAPTERS[ci];
  engine.phase = 'chapterCard';
  engine.run = null;
  engine.aliasText = null;
  epi = null;
  engine.voidCardTimer = 0;
  clearRadioAll();
  clearDialog();
  hideStoryLayer();
  hideGoal();
  hideChoiceStrip();
  hideSilenceCard();
  hideVoidCard();
  hideOverlayAll();
  setStageAtmo(ch);
  if (ch && !keepDone) {
    save.chapter = ch.id;
    if (!Array.isArray(save.unlocked.chapters)) save.unlocked.chapters = [];
    addUnique(save.unlocked.chapters, ch.id);
  }
  if (!keepDone) persistSave();
  if (!ch) return;
  const seg = ch.segment || {};
  setText('chapter-card-kicker', ch.kicker || ch.fullTitle || '');
  setText('chapter-card-title', ch.title || ch.fullTitle || '');
  setText('chapter-card-seg', (seg.startS != null ? seg.startS : 0) + ' → ' + (seg.endS != null ? seg.endS : 0) + ' M · ' + (ch.atmosphereLabel || ch.atmosphere || ''));
  const goal = ch.goal || {};
  const goalText = [goal.label, goal.hint].filter(Boolean).join(' · ');
  setText('chapter-card-goal', goalText);
  setText('chapter-card-reveal', (ch.card && (ch.card.tagline || (ch.card.lines && ch.card.lines[0]))) || '');
  const ep = engine.epitaph;
  setText('chapter-card-epitaph', (ep && ep.text) ? (T('epitaphEchoPrefix', '山脚碑上留着上一夜的字：') + ep.text) : '');
  setText('chapter-card-start', T('chapterStart', '开始 · Enter'));
  setText('story-btn-newgame', T('newNight', '重新开始一夜'));
  setShow('chapter-card', true);
}

function startChapterFromCard() {
  if (!engine || engine.phase !== 'chapterCard') return false;
  if (engine.replayKeepDone) {
    const ch = CHAPTERS[engine.chapterIndex];
    if (ch) { save.chapter = ch.id; persistSave(); }
    engine.replayKeepDone = false;
  }
  setShow('chapter-card', false);
  enterPreRace(engine.chapterIndex);
  return true;
}

function enterPreRace(idx, opts) {
  const o = opts || {};
  const ci = clamp(Number(idx) || 0, 0, Math.max(0, CHAPTERS.length - 1));
  engine.chapterIndex = ci;
  const ch = CHAPTERS[ci];
  engine.phase = 'preRace';
  if (typeof document !== 'undefined') document.documentElement.classList.add('story-prerace');
  engine.voidCardTimer = 0;
  apiSetStoryPaused(true);
  clearChoiceButtons();
  clearBox('story-choices');
  hideStoryLayer();
  hideGoal();
  hideChoiceStrip();
  hideSilenceCard();
  hideVoidCard();
  hideOverlayAll();
  setShow('chapter-card', false);
  setStageAtmo(ch);
  if (!ch) return;
  const scene = ch.preRace || { id: 'pre-' + ch.id, lines: [], choice: null, afterChoice: [], optional: [] };
  startScene(scene, {
    kind: 'preRace',
    title: ch.fullTitle || ch.title || '',
    onComplete: launchRace,
  });
  if (o.keepRun) { /* run kept for void conds */ }
}

function ensureSegmentApplied(seg) {
  const g = api();
  let gs = null;
  if (g && typeof g.getSegment === 'function') {
    try { gs = g.getSegment(); } catch (err) { gs = null; }
  }
  if (gs && gs.active && Math.abs(Number(gs.startS) - Number(seg.startS)) < 0.5 && Math.abs(Number(gs.endS) - Number(seg.endS)) < 0.5) return true;
  if (g && typeof g.setSegment === 'function') {
    try { g.setSegment({ startS: seg.startS, endS: seg.endS, startLabel: seg.startLabel, endLabel: seg.endLabel }); } catch (err) { /* ignore */ }
  }
  return false;
}
function manualGridFallback(seg) {
  // 仅当 game.js resetRace 未支持 opts 时的兜底平移（正常路径不会走到）
  const g = api();
  const st = g && g.state;
  const pl = g && g.player;
  const ais = g && Array.isArray(g.aiCars) ? g.aiCars : null;
  if (!st || !pl) return;
  const C = (g && g.constants) || {};
  const PSZ = C.PLAYER_START_Z != null ? C.PLAYER_START_Z : 11;
  const PSL = C.PLAYER_START_LAT != null ? C.PLAYER_START_LAT : 1.9;
  const PSP = C.PLAYER_START_POS != null ? C.PLAYER_START_POS : 3;
  const AGZ = Array.isArray(C.AI_GRID_Z) ? C.AI_GRID_Z : [4, 4, 11, 18, 18, 25, 25];
  const ALN = Array.isArray(C.AI_LANES) ? C.AI_LANES : [-1.9, 1.9, -1.9, 1.9, -1.9, 1.9, -1.9];
  const startS = Number(seg.startS) || 0;
  pl.z = PSZ - startS;
  pl.lat = PSL;
  if (ais) {
    for (let i = 0; i < ais.length; i++) {
      ais[i].z = (AGZ[i] != null ? AGZ[i] : 25) - startS;
      ais[i].lat = ALN[i] != null ? ALN[i] : 0;
      ais[i].targetLat = ALN[i] != null ? ALN[i] : 0;
    }
  }
  st.pos = PSP;
  st.time = 0;
}

function launchRace() {
  const ch = currentChapter();
  if (!ch) return;
  const idx = engine.chapterIndex;
  const seg = ch.segment || { startS: 0, endS: 5000, startLabel: null, endLabel: null };
  const segObj = {
    startS: seg.startS != null ? Number(seg.startS) : 0,
    endS: seg.endS != null ? Number(seg.endS) : 5000,
    startLabel: seg.startLabel,
    endLabel: seg.endLabel,
  };
  engine.attemptCounter = (Number(engine.attemptCounter) || 0) + 1;
  engine.run = freshRun(idx, engine.attemptCounter);
  const run = engine.run;
  run.startS = segObj.startS;
  run.endS = segObj.endS;
  evq.length = 0;
  clearRadioAll();
  hideStoryLayer();
  setShow('chapter-card', false);
  hideVoidCard();
  hideSilenceCard();
  hideChoiceStrip();
  clearGameKeys();
  apiSetStoryPaused(false);
  apiSetStoryChapterEnded(false);
  // 调用 game.js 开局（带章节区间）
  let applied = false;
  const g = api();
  if (g && typeof g.resetRace === 'function') {
    try { g.resetRace({ startS: segObj.startS, endS: segObj.endS, startLabel: segObj.startLabel, endLabel: segObj.endLabel, story: true }); }
    catch (err) { console.error('[story] resetRace failed', err); try { g.resetRace(); } catch (err2) { /* ignore */ } }
    applied = ensureSegmentApplied(segObj);
  }
  if (!applied) manualGridFallback(segObj);
  // 同步本趟边沿快照（resetRace 后）
  const st = (api() && api().state) || {};
  const pl = (api() && api().player) || {};
  run.prevPos = st.pos !== undefined ? st.pos : 3;
  run.prevRailHit = Number(st.railHit) || 0;
  run.railHit = Number(st.railHit) || 0;
  run.prevNitroActive = !!pl.nitroActive;
  run.prevNitroLock = !!pl.nitroLock;
  run.prevRailContact = !!st.railContact;
  // 进入 racing
  engine.phase = 'racing';
  if (typeof document !== 'undefined') document.documentElement.classList.remove('story-prerace');
  setStageAtmo(ch);
  setShow('story-goal', true);
  setText('story-goal-label', (ch.goal && ch.goal.label) || '');
  setText('story-goal-sub', (ch.goal && ch.goal.hint) || '');
  updateGoalBudget();
}

// ---- 作废 / 手动重开（contract §4.3） ----
function resetInRaceVarsForVoid() {
  const idx = engine.chapterIndex;
  if (idx === 1 && save.kai) save.kai.k_face = '未定';
  else if (idx === 2 && save.lan) save.lan.lan_reply = '未定';
  else if (idx === 4 && save.ask) save.ask.name_asked = null;
  // ch0 无；ch3 yin_deal 保留不重问
}
function voidChapter(reason) {
  if (!engine || engine.phase !== 'racing') return false;
  const run = engine.run;
  if (!run) return false;
  const idx = engine.chapterIndex;
  const ch = CHAPTERS[idx];
  const why = reason || 'manual';
  run.voidReason = why;
  engine.phase = 'void';
  apiSetStoryPaused(true);
  clearGameKeys();
  // 清空无线电 / 选项层 / 静默
  clearRadioAll();
  if (run.choiceActive) { run.choiceActive = null; }
  hideChoiceStrip();
  hideSilenceCard();
  hideGoal();
  if (run.silence) { run.silence = false; run.silenceTimer = 0; }
  // ① 当前章赛中变量内存复位（冻结）
  resetInRaceVarsForVoid();
  // ② 持久化仅写 void 字段（内存已复位 → persist 写入的即已提交值）
  if (!Array.isArray(save.ledger.attempts)) save.ledger.attempts = [0, 0, 0, 0, 0];
  if (!Array.isArray(save.ledger.lastVoid)) save.ledger.lastVoid = [null, null, null, null, null];
  if (!Array.isArray(save.ledger.lastVoidAt)) save.ledger.lastVoidAt = [null, null, null, null, null];
  save.ledger.attempts[idx] = (Number(save.ledger.attempts[idx]) || 0) + 1;
  save.ledger.lastVoid[idx] = why;
  save.ledger.lastVoidAt[idx] = curRoadLen();
  if (idx === 4 && save.ask) save.ask.name_asked = null;
  persistSave();
  if (why === 'manual') {
    // 不播作废卡，直接回本章赛前（ch4 回 4-P 重问）
    run.voidReason = 'manual';
    enterPreRace(idx);
    return true;
  }
  // ③ 作废演出卡 1.2s → chapter.postRace.void → 回本章 preRace
  const fr = (ch && ch.failRule) || {};
  engine.voidCardTimer = RADIO_RULES.VOID_CARD_SEC;
  const card = $('story-void-card');
  if (card && (!card.textContent || !card.textContent.trim())) card.textContent = T('voidCard', '作废 · 这趟不算');
  setText('story-void-sub', why === 'timeout' ? (fr.timeoutNote || '') : '');
  setShow('story-void-card', true);
  return true;
}
function startVoidScene() {
  const idx = engine.chapterIndex;
  const ch = CHAPTERS[idx];
  const scene = ch && ch.postRace ? ch.postRace.void : null;
  if (scene) {
    startScene(scene, {
      kind: 'void',
      title: ch.fullTitle || ch.title || '',
      onComplete: () => enterPreRace(engine.chapterIndex),
    });
  } else {
    enterPreRace(idx);
  }
}
function manualRestart() {
  if (!engine || engine.phase !== 'racing') return;
  voidChapter('manual');
}

// ---- 结算完成 → 赛后 ----
function onSettlementComplete() {
  if (!engine || engine.phase !== 'settlement') return;
  const run = engine.run;
  if (!run) return;
  const idx = engine.chapterIndex;
  const ch = CHAPTERS[idx];
  apiSetStoryPaused(true);
  if (!ch) { engine.phase = 'postRace'; return; }
  if (idx === 4) {
    const out = run.outcome || {};
    engine.phase = 'postRace';
    if (out.epitaphMode === 'none') {
      // 结局 D：先播 4-D DOM 追加（ENDINGS.D.lines），关闭后显示 D 面板
      const lines = (ENDINGS && ENDINGS.D && Array.isArray(ENDINGS.D.lines)) ? ENDINGS.D.lines : [];
      startLinesScene(lines, {
        id: 'ending-D', kind: 'postRace', title: ch.fullTitle || ch.title || '',
        onComplete: () => enterEpitaph(),
      });
    } else {
      // A-only 或 ABC：播 chapter.postRace.win（B 段）→ 落笔面板
      const scn = ch.postRace && ch.postRace.win;
      if (scn) {
        startScene(scn, {
          kind: 'postRace', title: ch.fullTitle || ch.title || '',
          onComplete: () => enterEpitaph(),
        });
      } else {
        enterEpitaph();
      }
    }
    return;
  }
  engine.phase = 'postRace';
  const out = run.outcome || {};
  let scn = null;
  if (idx === 0) scn = ch.postRace && ch.postRace.win;
  else scn = out.win ? (ch.postRace && ch.postRace.win) : ((ch.postRace && ch.postRace.lose) || (ch.postRace && ch.postRace.win));
  const coda = (idx === 0 && ch.postRace && ch.postRace.coda) ? ch.postRace.coda : null;
  const afterMain = () => {
    if (coda) {
      startScene(coda, {
        kind: 'postRace', title: ch.fullTitle || ch.title || '',
        onComplete: () => commitAndAdvance(),
      });
    } else {
      commitAndAdvance();
    }
  };
  if (scn) {
    startScene(scn, {
      kind: 'postRace', title: ch.fullTitle || ch.title || '',
      onComplete: afterMain,
    });
  } else {
    afterMain();
  }
}

function commitAndAdvance() {
  const idx = engine.chapterIndex;
  const nextIdx = idx + 1;
  const nextCh = CHAPTERS[nextIdx];
  if (!Array.isArray(save.ledger.attempts)) save.ledger.attempts = [0, 0, 0, 0, 0];
  if (nextCh) {
    save.chapter = nextCh.id;
    if (!Array.isArray(save.unlocked.chapters)) save.unlocked.chapters = [];
    addUnique(save.unlocked.chapters, nextCh.id);
  }
  persistSave(); // ③ ch0–ch3 postRace DOM 关闭瞬间：一次性提交账本/判定变量/k_face/lan_reply/chapter/解锁
  engine.run = null;
  clearRadioAll();
  if (nextCh) enterChapterCard(nextIdx);
  else enterChapterCard(idx);
}

// ============================================================================
// 10. 终章落笔模块 #ov-epitaph 与结局 A/B/C/D（contract §4.7）
// ============================================================================
function epiMetrics() {
  const run = engine && engine.run;
  const out = run && run.outcome ? run.outcome : null;
  const st = (api() && api().state) || {};
  const pos = (out && out.pos != null) ? Number(out.pos) : (Number(st.pos) || 3);
  const finishTime = (out && out.finishTime != null) ? Number(out.finishTime) : (Number(st.finishTime) || 0);
  return { pos, finishTime };
}
function ledgerDirtyNow() {
  const L = save && save.ledger ? save.ledger : {};
  return (Number(L.railHits) || 0) > 0 || (L.nitro !== null && L.nitro !== undefined);
}
function endingBAliasBounds() {
  const B = (ENDINGS && ENDINGS.B) || {};
  const min = B.aliasMin != null ? Number(B.aliasMin) : 2;
  const max = B.aliasMax != null ? Number(B.aliasMax) : 6;
  return { min, max, error: B.aliasError || '代号 2–6 个字' };
}
function buildEpitaphText(choice, alias) {
  const { pos, finishTime } = epiMetrics();
  const empty = T('emptyLine', '1:12.68　［　　　］');
  const dirty = ledgerDirtyNow();
  const clause = ledgerClauseText();
  const ledgerLine = dirty ? ('账未清：' + clause) : '';
  const lines = [];
  if (choice === 'A') {
    const A = endingDef('A');
    lines.push(String(empty).replace(/［[^］]*］/, '［阿屿］'));
    const sign = fmtText(A.signTemplate || '代刻：三号位 · 终章第 {N} 名', fmtCtx({ N: String(pos) }));
    lines.push(sign);
    if (ledgerLine) lines.push(ledgerLine);
  } else if (choice === 'B') {
    const B = endingDef('B');
    lines.push(empty);
    const l2 = fmtText(B.line2Template || '{代号}　{Tfin} · 今夜最快', fmtCtx({ '代号': alias || '', Tfin: fmtTime(finishTime) }));
    lines.push(l2);
    if (ledgerLine) lines.push(ledgerLine);
    const breakTime = B.breakTime != null ? Number(B.breakTime) : 72.68;
    if (finishTime > 0 && finishTime < breakTime) {
      lines.push(B.hiddenBreakLine || '打破 1:12.68 · 碑上最快');
    }
  } else {
    lines.push(empty);
  }
  return lines.filter((x) => x !== '').join('\n');
}
function updateEpiPreview() {
  if (!epi || epi.panel !== 'B') return;
  const { finishTime } = epiMetrics();
  const B = endingDef('B');
  const lines = [];
  const alias = epi.alias || '';
  const bounds = endingBAliasBounds();
  const alen = Array.from(alias).length;
  if (!(alias.length > 0 && alen >= bounds.min && alen <= bounds.max)) { setText('epi-preview', ''); return; }
  const l2 = fmtText(B.line2Template || '{代号}　{Tfin} · 今夜最快', fmtCtx({ '代号': alias, Tfin: fmtTime(finishTime) }));
  lines.push(l2);
  if (ledgerDirtyNow()) lines.push('账未清：' + ledgerClauseText());
  const breakTime = B.breakTime != null ? Number(B.breakTime) : 72.68;
  if (finishTime > 0 && finishTime < breakTime) lines.push(B.hiddenBreakLine || '打破 1:12.68 · 碑上最快');
  setText('epi-preview', lines.join('\n'));
}
function hideEpiPanels() {
  setHiddenShow('epi-panel-a', false);
  setHiddenShow('epi-panel-b', false);
  setHiddenShow('epi-panel-c', false);
}
function applyEpitaphChrome() {
  setText('ov-kicker', T('epitaphKicker', '终章 · 山神'));
  const title = $('ov-title');
  if (title) {
    title.textContent = T('epitaphTitle', '最后一行');
    if (title.classList) { title.classList.add('finish'); title.classList.remove('gold'); }
  }
  setText('ov-sub', T('epitaphSub', '山脚计时碑'));
}

function enterEpitaph() {
  if (!engine) return;
  engine.phase = 'epitaph';
  apiSetStoryPaused(true);
  hideStoryLayer();
  const out = (engine.run && engine.run.outcome) || {};
  const pos = out.pos != null ? Number(out.pos) : ((api() && api().state && Number(api().state.pos)) || 3);
  const nameAsked = out.nameAsked === true;
  const mode = nameAsked ? 'A-only' : (pos === 1 ? 'ABC' : 'D');
  epi = { mode, panel: null, alias: '', aliasRaw: '', submitted: false };
  const ov = $('overlay');
  if (ov) {
    if (ov.style) ov.style.display = 'flex';
    if (ov.classList) ov.classList.add('story-epitaph', 'story-interactive');
  }
  applyEpitaphChrome();
  const ove = $('ov-epitaph');
  if (ove) { ove.hidden = false; if (ove.classList) ove.classList.add('show'); }
  setText('epi-heading', T('epitaphHeading', '最后一行'));
  const emptyEl = $('epi-empty-line');
  if (emptyEl) { emptyEl.hidden = false; if (emptyEl.style) emptyEl.style.display = ''; emptyEl.textContent = T('emptyLine', '1:12.68　［　　　］'); }
  setHiddenShow('epi-result', false);
  setText('epi-result', '');
  setText('epi-c-note', '');
  setText('epi-alias-error', '');
  setText('epi-preview', '');
  hideEpiPanels();
  const choices = $('epi-choices');
  const btnA = $('epi-btn-a'), btnB = $('epi-btn-b'), btnC = $('epi-btn-c');
  const rerun = $('epi-rerun'), cta = $('ov-cta');
  if (mode === 'D') {
    if (choices) { choices.hidden = true; if (choices.classList) choices.classList.remove('show'); }
    if (btnA) btnA.disabled = true;
    if (btnB) btnB.disabled = true;
    if (btnC) btnC.disabled = true;
    setText('epi-note', (ENDINGS && ENDINGS.D && ENDINGS.D.note) || '山只认最快的手');
    if (rerun) { rerun.hidden = false; if (rerun.classList) rerun.classList.add('show'); rerun.textContent = T('rerunD', '再跑一趟（终章重来）'); }
    if (cta) { cta.textContent = ''; if (cta.classList) cta.classList.remove('interactive'); }
  } else {
    if (choices) { choices.hidden = false; if (choices.classList) choices.classList.add('show'); }
    if (rerun) { rerun.hidden = true; if (rerun.classList) rerun.classList.remove('show'); }
    if (mode === 'A-only') {
      if (btnA) { btnA.disabled = false; btnA.textContent = T('btnANameKnown', '替他落款：阿屿 1:12.68'); }
      if (btnB) { btnB.disabled = true; btnB.textContent = T('btnB', '写上自己：输入 2–6 字代号'); }
      if (btnC) { btnC.disabled = true; btnC.textContent = T('btnC', '留住空白：待下一个人'); }
      setText('epi-note', T('grayNote', '名字是从你嘴里问出来的，账记在你头上：你得替他把这一行填上'));
    } else {
      if (btnA) { btnA.disabled = false; btnA.textContent = T('btnANameUnknown', '替他落款：那个不能提的名字'); }
      if (btnB) { btnB.disabled = false; btnB.textContent = T('btnB', '写上自己：输入 2–6 字代号'); }
      if (btnC) { btnC.disabled = false; btnC.textContent = T('btnC', '留住空白：待下一个人'); }
      setText('epi-note', '');
    }
    if (cta) { cta.textContent = ''; if (cta.classList) cta.classList.remove('interactive'); }
  }
}

function onEpiBtnA() {
  if (!engine || engine.phase !== 'epitaph' || !epi) return;
  if (epi.mode === 'A-only') { submitEpitaph('A'); return; }
  if (epi.mode === 'ABC') {
    epi.panel = 'A-confirm';
    hideEpiPanels();
    setHiddenShow('epi-panel-a', true);
    setText('epi-confirm-text', T('confirmPrompt', '问出这个名字，你就得替他守这一行，不能反悔'));
    setText('epi-confirm-yes', T('confirmYes', '确认落款'));
    setText('epi-confirm-no', T('confirmNo', '再想想'));
  }
}
function onEpiBtnB() {
  if (!engine || engine.phase !== 'epitaph' || !epi || epi.mode !== 'ABC') return;
  epi.panel = 'B';
  hideEpiPanels();
  setHiddenShow('epi-panel-b', true);
  const bounds = endingBAliasBounds();
  const input = $('epi-alias-input');
  if (input) {
    if (input.maxLength !== bounds.max) input.maxLength = bounds.max;
    input.value = epi.aliasRaw || '';
    const raw = input.value || '';
    epi.aliasRaw = raw;
    epi.alias = String(raw).trim();
    const trimmed = epi.alias;
    const len = Array.from(trimmed).length;
    const valid = trimmed.length > 0 && len >= bounds.min && len <= bounds.max;
    setText('epi-alias-error', valid ? '' : bounds.error);
    const sub = $('epi-b-submit');
    if (sub) sub.disabled = !valid;
    updateEpiPreview();
    try { if (input.focus) input.focus(); } catch (err) { /* ignore */ }
  }
}
function onEpiBtnC() {
  if (!engine || engine.phase !== 'epitaph' || !epi || epi.mode !== 'ABC') return;
  epi.panel = 'C';
  hideEpiPanels();
  setHiddenShow('epi-panel-c', true);
  const sub = $('epi-c-submit');
  if (sub) sub.textContent = T('submitC', '留住空白');
}
function cancelEpiPanel() {
  if (epi) epi.panel = null;
  hideEpiPanels();
}
function confirmAYes() {
  if (!epi || epi.panel !== 'A-confirm') return;
  submitEpitaph('A');
}
function onAliasInput(value) {
  if (!engine || engine.phase !== 'epitaph' || !epi || epi.panel !== 'B') return;
  const raw = value == null ? '' : String(value);
  epi.aliasRaw = raw;
  const trimmed = raw.trim();
  epi.alias = trimmed;
  const bounds = endingBAliasBounds();
  const len = Array.from(trimmed).length;
  const valid = trimmed.length > 0 && len >= bounds.min && len <= bounds.max;
  setText('epi-alias-error', valid ? '' : bounds.error);
  const sub = $('epi-b-submit');
  if (sub) sub.disabled = !valid;
  updateEpiPreview();
}
function trySubmitB() {
  if (!epi || epi.panel !== 'B') return;
  const bounds = endingBAliasBounds();
  const trimmed = String(epi.alias || '').trim();
  const len = Array.from(trimmed).length;
  if (trimmed.length === 0 || len < bounds.min || len > bounds.max) {
    setText('epi-alias-error', bounds.error);
    const sub = $('epi-b-submit');
    if (sub) sub.disabled = true;
    return;
  }
  submitEpitaph('B', trimmed);
}

function submitEpitaph(choice, aliasOverride) {
  if (!engine || engine.phase !== 'epitaph' || !epi || epi.submitted) return false;
  const mode = epi.mode;
  if (mode === 'D') return false;
  if (mode === 'A-only' && choice !== 'A') return false;
  if (mode === 'ABC' && !(choice === 'A' || choice === 'B' || choice === 'C')) return false;
  let alias = null;
  if (choice === 'A') {
    alias = '阿屿';
  } else if (choice === 'B') {
    const bounds = endingBAliasBounds();
    alias = String(aliasOverride !== undefined ? aliasOverride : epi.alias || '').trim();
    const len = Array.from(alias).length;
    if (alias.length === 0 || len < bounds.min || len > bounds.max) {
      setText('epi-alias-error', bounds.error);
      const sub = $('epi-b-submit');
      if (sub) sub.disabled = true;
      return false;
    }
  }
  epi.submitted = true;
  const { pos, finishTime } = epiMetrics();
  const dirty = ledgerDirtyNow();
  const text = buildEpitaphText(choice, alias);
  const ep = {
    version: 1,
    choice,
    alias: choice === 'A' ? '阿屿' : (choice === 'B' ? alias : null),
    rank: pos,
    finishTime,
    ledgerLine: dirty,
    text,
    savedAt: Date.now(),
  };
  engine.epitaph = ep;
  engine.aliasText = (choice === 'A') ? '阿屿' : (choice === 'B' ? alias : null);
  persistEpitaph(ep);
  // ④ 提交：chapter='done'、解锁结局、账本（内存已采样）持久化
  save.chapter = 'done';
  if (!Array.isArray(save.unlocked.endings)) save.unlocked.endings = [];
  addUnique(save.unlocked.endings, choice);
  persistSave();
  if (engine.run) engine.run.epitaphChoice = choice;
  // 提交瞬间锁死 UI：移除交互类并隐藏 overlay，进入 ending 阶段在 #story-layer 播结局段
  hideOverlayAll();
  epi.panel = null;
  hideEpiPanels();
  engine.phase = 'ending';
  const ending = (ENDINGS && ENDINGS[choice]) ? ENDINGS[choice] : null;
  const lines = (ending && Array.isArray(ending.lines)) ? ending.lines : [];
  const ch = currentChapter();
  startLinesScene(lines, {
    id: 'ending-' + choice,
    kind: 'ending',
    title: (ch && (ch.fullTitle || ch.title)) || '',
    onComplete: () => enterDone(),
  });
  return true;
}

function resultTextFor(ep) {
  const parts = [];
  if (ep && ep.text) parts.push(ep.text);
  const def = ep && ep.choice ? endingDef(ep.choice) : null;
  if (def) {
    const tag = def.tag || ('结局 ' + def.id);
    parts.push(tag + (def.title ? ' · ' + def.title : ''));
  }
  const fullDel = save.trust === '师承' && ledgerCleanNow();
  parts.push('钥匙归属：' + (fullDel ? '亲手交' : '留在碑前石沿'));
  return parts.join('\n');
}

function enterDone() {
  if (!engine) return;
  engine.phase = 'done';
  apiSetStoryPaused(true);
  hideStoryLayer();
  hideGoal();
  hideChoiceStrip();
  hideSilenceCard();
  hideVoidCard();
  const ov = $('overlay');
  if (ov) {
    if (ov.style) ov.style.display = 'flex';
    if (ov.classList) ov.classList.add('story-epitaph', 'story-interactive');
  }
  applyEpitaphChrome();
  const ove = $('ov-epitaph');
  if (ove) { ove.hidden = false; if (ove.classList) ove.classList.add('show'); }
  setText('epi-heading', T('epitaphHeadingDone', '碑面'));
  const emptyEl = $('epi-empty-line');
  if (emptyEl) { if (emptyEl.style) emptyEl.style.display = 'none'; }
  const choices = $('epi-choices');
  if (choices) { choices.hidden = true; if (choices.classList) choices.classList.remove('show'); }
  setText('epi-note', '');
  hideEpiPanels();
  const rerun = $('epi-rerun');
  if (rerun) { rerun.hidden = true; if (rerun.classList) rerun.classList.remove('show'); }
  const res = $('epi-result');
  if (res) {
    res.hidden = false;
    if (res.classList) res.classList.add('show');
    res.textContent = resultTextFor(engine.epitaph);
  }
  const cta = $('ov-cta');
  if (cta) {
    cta.textContent = T('newNight', '重新开始一夜');
    if (cta.classList) cta.classList.add('interactive');
  }
}

function rerunD() {
  if (!engine || engine.phase !== 'epitaph' || !epi || epi.mode !== 'D') return false;
  // D 不写 epitaph；持久化当前账本（含 D 趟采样）、attempts[4]+1、lastVoid 不写、name_asked 清回 null
  if (!Array.isArray(save.ledger.attempts)) save.ledger.attempts = [0, 0, 0, 0, 0];
  save.ledger.attempts[4] = (Number(save.ledger.attempts[4]) || 0) + 1;
  if (save.ask) save.ask.name_asked = null;
  save.chapter = 'ch4';
  persistSave();
  engine.run = null;
  engine.aliasText = null;
  epi = null;
  engine.phase = 'boot'; // 过渡：enterPreRace 会置 preRace
  clearRadioAll();
  hideOverlayAll();
  hideEpiPanels();
  clearDialog();
  enterPreRace(4);
  return true;
}

function doNewGame() {
  if (!engine) return false;
  save = cloneDefaultState();
  engine.epitaph = loadEpitaph(); // 保留 akina_story_epitaph 回显
  engine.aliasText = null;
  engine.run = null;
  epi = null;
  engine.voidCardTimer = 0;
  clearRadioAll();
  clearDialog();
  hideStoryLayer();
  hideEpiPanels();
  hideOverlayAll();
  hideVoidCard();
  persistSave();
  enterChapterCard(0);
  return true;
}

// ============================================================================
// 11. tick 主循环（storyClock 唯一计时）
// ============================================================================
let modalInertOn = false;
function syncModalInert() {
  const on = isBlockingState();
  if (on === modalInertOn) return;
  modalInertOn = on;
  if (typeof document === 'undefined') return;
  for (const sel of ['#buttons', '#speedwrap', '#minimap', '#hint', '#toast']) {
    const el = document.querySelector(sel);
    if (el) { try { el.inert = on; } catch (err) { /* ignore */ } }
  }
}
function tickCore(dt, meta) {
  if (!engine) return;
  syncModalInert();
  let d = Number(dt);
  if (!isFinite(d) || d < 0) d = 0;
  engine.clock += d;
  const run = engine.run;
  if (run) run.storyClock = engine.clock;

  // 对话打字机（30 字/秒）
  updateDialogTyping(d);

  // 作废卡 1.2s → 作废 DOM
  if (engine.phase === 'void' && engine.voidCardTimer > 0) {
    engine.voidCardTimer -= d;
    if (engine.voidCardTimer <= 0) {
      engine.voidCardTimer = 0;
      hideVoidCard();
      startVoidScene();
    }
  }

  // 终章静默旁白卡 ~2.5s 淡出（run.silence 状态保持到冲线帧）
  if (run && run.silence && run.silenceTimer > 0) {
    run.silenceTimer -= d;
    if (run.silenceTimer <= 0) {
      run.silenceTimer = 0;
      hideSilenceCard();
    }
  }

  // racing：事件 → 边沿 → 触发 → 选项倒计时 → 作废判定
  if (engine.phase === 'racing' && run) {
    processRacingTick(d);
    if (engine.phase === 'racing') updateGoalBudget();
    if (engine.phase === 'racing' && engine.run === run && run.choiceActive) {
      tickRaceChoice(d);
    }
  } else if (evq.length && engine.phase !== 'settlement') {
    evq.length = 0; // 非 racing 帧的陈旧事件不入账
  }

  // 无线电：计时/冷却/队列泵（racing 与 settlement）
  if (engine.phase === 'racing' || engine.phase === 'settlement') updateRadio(d);

  // 结算批与 must-play 全部播完 → 进入 postRace / ch4 分派
  if (engine.phase === 'settlement' && engine.run && radioIdle()) {
    onSettlementComplete();
  }
}

function onGameTick(dt, meta) {
  if (!engine || !engine.booted) return;
  try { tickCore(dt, meta); }
  catch (err) { if (typeof console !== 'undefined' && console.error) console.error('[story] tick error', err); }
}

// ============================================================================
// 12. 输入路由（contract §4.9 / 设计稿 §9.4.2）
// ============================================================================
function isBlockingState() {
  if (!engine) return false;
  const p = engine.phase;
  if (p === 'chapterCard' || p === 'preRace' || p === 'postRace' || p === 'void' || p === 'epitaph' || p === 'ending' || p === 'done') return true;
  return hasShow('story-layer') || hasShow('chapter-card') || hasShow('story-void-card') || hasShow('ov-epitaph');
}
function isTextInputTarget(target) {
  if (!target || !target.closest) return false;
  try { return !!target.closest('input, textarea, select'); } catch (err) { return false; }
}
function isOverlayButton(el) {
  if (!el || el.tagName !== 'BUTTON' || !el.closest) return false;
  try { return !!el.closest(BLOCKED_UI_SELECTOR); } catch (err) { return false; }
}
function handleEscapeKey() {
  if (engine && engine.phase === 'epitaph' && epi && epi.panel) cancelEpiPanel();
}
function handleBlockedKey(code) {
  const p = engine.phase;
  if (code === 'Escape') { handleEscapeKey(); return; }
  if (code === 'KeyR') return; // 阻塞态一律不重开
  const isEnter = (code === 'Enter' || code === 'NumpadEnter' || code === 'Space' || code === 'NumpadEnter');
  if (isEnter) {
    if (p === 'chapterCard') { startChapterFromCard(); return; }
    if (p === 'done') { doNewGame(); return; }
    if (p === 'preRace' || p === 'postRace' || p === 'void' || p === 'ending') {
      if (dlg && dlg.active) advanceDialog();
      return;
    }
    // epitaph / done：只允许通过按钮（点击或聚焦后 Enter/Space 原生激活）
    return;
  }
  const dm = /^(?:Digit|Numpad)([123])$/.exec(code);
  if (dm) {
    const idx = Number(dm[1]) - 1;
    if (p === 'preRace' || p === 'postRace' || p === 'void' || p === 'ending') {
      if (dlg && dlg.active && (dlg.mode === 'choice' || dlg.mode === 'confirm')) selectDialogOptionByIndex(idx);
    }
    return;
  }
}

function onKeyDownCapture(e) {
  try {
    if (!engine || !engine.booted) return;
    const code = e.code || '';
    const target = e.target;
    const inInput = isTextInputTarget(target);
    const blocking = isBlockingState();
    if (blocking) {
      clearGameKeys();
      if (inInput) {
        if (code === 'Escape') {
          if (e.preventDefault) e.preventDefault();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          handleEscapeKey();
        }
        // 其余按键交给输入框；document 冒泡阶段监听会阻断 game.js 收尾
        return;
      }
      const active = (typeof document !== 'undefined') ? document.activeElement : null;
      if (isOverlayButton(active) && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space')) {
        // 聚焦在剧情按钮上：让原生 click 触发动作；document 冒泡监听阻断 game.js
        return;
      }
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      const primary = ['Enter', 'NumpadEnter', 'Space', 'Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3', 'Escape', 'KeyR'].includes(code);
      if ((primary || code.indexOf('Arrow') === 0) && e.preventDefault) e.preventDefault();
      if (primary && !e.repeat) handleBlockedKey(code);
      return;
    }
    if (engine.phase === 'settlement') {
      if (code === 'KeyR' || code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
        if (e.preventDefault) e.preventDefault();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        clearGameKeys();
      }
      return;
    }
    if (engine.phase === 'racing') {
      if (code === 'KeyR') {
        if (e.preventDefault) e.preventDefault();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        clearGameKeys();
        if (!e.repeat) manualRestart();
        return;
      }
      const run = engine.run;
      if (run && run.choiceActive) {
        const cm = /^(?:Digit|Numpad)([123])$/.exec(code);
        if (cm) {
          if (e.preventDefault) e.preventDefault();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
          if (!e.repeat) chooseRaceOptionByIndex(Number(cm[1]) - 1);
          return;
        }
      }
      return; // 其余按键（W/A/S/D/Shift/Space/方向键等）全部放行给 game.js
    }
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) console.error('[story] keydown handler error', err);
  }
}

// document 冒泡阶段：阻断从阻塞 UI（按钮/输入框）冒出的事件到达 window 的 game.js 监听
function onDocKeyDownBubble(e) {
  try {
    if (!engine || !engine.booted) return;
    if (!isBlockingState()) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (!t.closest(BLOCKED_UI_SELECTOR)) return;
    if (e.stopPropagation) e.stopPropagation();
    if (t.id === 'epi-alias-input') {
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        if (e.preventDefault) e.preventDefault();
        if (engine.phase === 'epitaph' && epi && epi.panel === 'B') trySubmitB();
      }
    }
  } catch (err) { /* ignore */ }
}

function findClickTarget(e, selector) {
  const t = e.target;
  if (!t || !t.closest) return null;
  try { return t.closest(selector); } catch (err) { return null; }
}
function onDocClick(e) {
  try {
    if (!engine || !engine.booted) return;
    // 动态按钮
    const sc = findClickTarget(e, '.story-choice');
    if (sc) {
      const id = sc.getAttribute ? sc.getAttribute('data-option-id') : null;
      if (id !== null) selectDialogOptionById(id);
      return;
    }
    const ask = findClickTarget(e, '.story-ask-btn');
    if (ask) {
      if (!ask.disabled) {
        const id = ask.getAttribute ? ask.getAttribute('data-ask-id') : null;
        if (id !== null) askOptional(id);
      }
      return;
    }
    const cb = findClickTarget(e, '.choice-btn');
    if (cb) {
      if (!cb.disabled) {
        const val = cb.getAttribute ? cb.getAttribute('data-choice-value') : null;
        if (val !== null) chooseRaceOption(val);
      }
      return;
    }
    const idEl = findClickTarget(e, '[id]');
    const id = idEl ? idEl.id : '';
    switch (id) {
      case 'chapter-card-start':
        if (engine.phase === 'chapterCard') startChapterFromCard();
        return;
      case 'story-btn-newgame':
        doNewGame();
        return;
      case 'story-next':
        if (dlg && dlg.active) advanceDialog();
        return;
      case 'epi-btn-a': onEpiBtnA(); return;
      case 'epi-btn-b': onEpiBtnB(); return;
      case 'epi-btn-c': onEpiBtnC(); return;
      case 'epi-confirm-yes': confirmAYes(); return;
      case 'epi-confirm-no': cancelEpiPanel(); return;
      case 'epi-b-submit': trySubmitB(); return;
      case 'epi-c-submit': submitEpitaph('C'); return;
      case 'epi-rerun': rerunD(); return;
      case 'ov-cta': {
        const cta = $('ov-cta');
        if (!cta || !cta.classList || !cta.classList.contains('interactive')) return;
        if (engine.phase === 'epitaph' && epi && epi.mode === 'D') { rerunD(); return; }
        if (engine.phase === 'done') { doNewGame(); return; }
        return;
      }
      default: break;
    }
    // 点击对话层空白：推进对话
    const inLayer = findClickTarget(e, '#story-layer');
    if (inLayer && isBlockingState()) {
      const onControl = findClickTarget(e, 'button, input, textarea, select, a');
      if (!onControl && dlg && dlg.active) advanceDialog();
    }
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) console.error('[story] click handler error', err);
  }
}
function onDocInput(e) {
  try {
    if (!engine || !engine.booted) return;
    const t = e && e.target;
    if (t && t.id === 'epi-alias-input') onAliasInput(t.value);
  } catch (err) { /* ignore */ }
}

function bindDomEvents() {
  if (engine.domBound) return;
  engine.domBound = true;
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('keydown', onKeyDownCapture, true);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('keydown', onDocKeyDownBubble, false);
    document.addEventListener('click', onDocClick, false);
    document.addEventListener('input', onDocInput, false);
  }
}

// ============================================================================
// 13. 测试钩子（contract §4.10）与 bootStory
// ============================================================================
function runSnapshot() {
  const run = engine ? engine.run : null;
  const clock = engine ? engine.clock : 0;
  if (!run) {
    return {
      storyClock: clock, attemptId: 0, chapterIndex: engine ? engine.chapterIndex : 0,
      railHit: 0, scrapes: 0, scrapeSec: 0, nitroUsed: false, kaiReveal: false,
      silence: false, voidReason: null, openingDone: false, budgetUsed: 0,
      finishReceived: false, outcome: null, choiceActive: null, passCount: {}, fired: [],
    };
  }
  return {
    storyClock: clock,
    attemptId: run.attemptId,
    chapterIndex: run.chapterIndex,
    railHit: run.railHit,
    scrapes: run.scrapes,
    scrapeSec: run.scrapeSec,
    nitroUsed: run.nitroUsed,
    kaiReveal: run.kaiReveal,
    silence: run.silence,
    voidReason: run.voidReason,
    yinPredOutcome: run.yinPredOutcome,
    openingDone: run.openingDone,
    budgetUsed: run.budgetUsed,
    finishReceived: run.finishReceived,
    outcome: run.outcome ? clone(run.outcome) : null,
    choiceActive: run.choiceActive ? {
      entryId: run.choiceActive.entry.id,
      timeLeft: run.choiceActive.timeLeft,
      total: run.choiceActive.total,
    } : null,
    passCount: Object.assign({}, run.passCount),
    fired: Array.from(run.fired),
  };
}
function radioQueueSnapshot() {
  const cur = radio.current;
  const must = [];
  for (let i = 0; i < radio.chainRemainder.length; i++) must.push(radio.chainRemainder[i].entry.id);
  for (let i = 0; i < radio.highQueue.length; i++) {
    const it = radio.highQueue[i];
    if (it.chain) for (let j = 0; j < it.chain.length; j++) must.push(it.chain[j].id);
    else if (it.entry && (it.entry.mustPlay || it.entry.chainGroup)) must.push(it.entry.id);
  }
  if (cur && (cur.mustPlay || cur.isChain)) must.unshift(cur.entry.id);
  return {
    current: cur ? {
      id: cur.entry.id, who: cur.who, speaker: cur.speaker, text: cur.text,
      priority: cur.priority, mustPlay: !!cur.mustPlay,
      remaining: Math.max(0, cur.dur - ((engine ? engine.clock : 0) - cur.startClock)),
      duration: cur.dur,
    } : null,
    queue: radio.queue.map((it) => it.entry.id),
    high: radio.highQueue.map((it) => (it.chain ? it.chain[0].id : it.entry.id)),
    mustPlay: must,
    played: radio.played.slice(),
    dropped: radio.dropped,
    playedCount: radio.playedCount,
    clock: engine ? engine.clock : 0,
    choiceActive: (engine && engine.run && engine.run.choiceActive) ? {
      entryId: engine.run.choiceActive.entry.id,
      timeLeft: engine.run.choiceActive.timeLeft,
    } : null,
    silence: !!(engine && engine.run && engine.run.silence),
  };
}
function domSnapshot() {
  const txt = (id) => { const el = $(id); return el ? (el.textContent || '') : ''; };
  const hasClass = (id, cls) => { const el = $(id); return !!(el && el.classList && el.classList.contains(cls)); };
  const btnList = (selector, root) => {
    if (!root || !root.querySelectorAll) return [];
    try {
      return Array.from(root.querySelectorAll(selector)).map((el) => ({
        id: el.getAttribute('data-option-id') || el.getAttribute('data-ask-id') || el.getAttribute('data-choice-value') || el.id || '',
        text: (el.textContent || '').trim(),
        disabled: !!el.disabled,
        hidden: !!el.hidden,
      }));
    } catch (err) { return []; }
  };
  const btnInfo = (id) => { const el = $(id); return el ? { text: (el.textContent || '').trim(), disabled: !!el.disabled } : { text: '', disabled: true }; };
  const panelShown = (id) => { const el = $(id); if (!el) return false; return !el.hidden && !(el.style && el.style.display === 'none'); };
  const ov = $('overlay');
  let ovDisplay = '';
  if (ov) {
    ovDisplay = ov.style ? ov.style.display : '';
    if (!ovDisplay && typeof getComputedStyle === 'function') {
      try { ovDisplay = getComputedStyle(ov).display || ''; } catch (err) { ovDisplay = ''; }
    }
  }
  const sImg = $('story-portrait');
  const rImg = $('radio-avatar');
  return {
    phase: engine ? engine.phase : 'boot',
    clock: engine ? engine.clock : 0,
    chapterId: chapterId(),
    sceneId: dlg ? dlg.sceneId : null,
    chapterCard: {
      shown: hasShow('chapter-card'),
      kicker: txt('chapter-card-kicker'), title: txt('chapter-card-title'), seg: txt('chapter-card-seg'),
      goal: txt('chapter-card-goal'), reveal: txt('chapter-card-reveal'), epitaph: txt('chapter-card-epitaph'),
      startText: txt('chapter-card-start'), newGameText: txt('story-btn-newgame'),
    },
    storyLayer: {
      shown: hasShow('story-layer'),
      sceneTitle: txt('story-scene-title'), speaker: txt('story-speaker'), text: txt('story-text'),
      portrait: sImg ? (sImg.getAttribute('src') || '') : '',
      choices: btnList('.story-choice', $('story-choices')),
      optional: btnList('.story-ask-btn', $('story-optional')),
      nextHidden: (() => { const nb = $('story-next'); return nb ? !!nb.hidden : true; })(),
      hint: txt('story-hint'),
    },
    radioBar: {
      shown: hasShow('radio-bar'),
      speaker: txt('radio-speaker'), text: txt('radio-text'),
      avatar: rImg ? (rImg.getAttribute('src') || '') : '',
      classes: (() => { const el = $('radio-bar'); return el ? (el.className || '') : ''; })(),
    },
    choiceStrip: {
      shown: hasShow('choice-strip'),
      question: txt('choice-question'),
      buttons: btnList('.choice-btn', $('choice-buttons')),
      timerWidth: (() => { const el = $('choice-timer-fill'); return el && el.style ? (el.style.width || '') : ''; })(),
    },
    storyGoal: { shown: hasShow('story-goal'), label: txt('story-goal-label'), sub: txt('story-goal-sub') },
    silenceCard: { shown: hasShow('silence-card'), text: txt('silence-card-text') },
    voidCard: { shown: hasShow('story-void-card'), text: txt('story-void-card'), sub: txt('story-void-sub') },
    overlay: {
      display: ovDisplay,
      classes: ov ? (ov.className || '') : '',
      kicker: txt('ov-kicker'), title: txt('ov-title'), sub: txt('ov-sub'),
      ctaText: txt('ov-cta'), ctaInteractive: hasClass('ov-cta', 'interactive'),
    },
    epitaph: {
      shown: hasShow('ov-epitaph'),
      heading: txt('epi-heading'), emptyLine: txt('epi-empty-line'), note: txt('epi-note'),
      choicesShown: (() => { const el = $('epi-choices'); return !!(el && !el.hidden); })(),
      buttons: { a: btnInfo('epi-btn-a'), b: btnInfo('epi-btn-b'), c: btnInfo('epi-btn-c') },
      panelA: { shown: panelShown('epi-panel-a'), text: txt('epi-confirm-text'), yesText: txt('epi-confirm-yes'), noText: txt('epi-confirm-no') },
      panelB: {
        shown: panelShown('epi-panel-b'), input: (() => { const el = $('epi-alias-input'); return el ? (el.value || '') : ''; })(),
        error: txt('epi-alias-error'), preview: txt('epi-preview'),
        submitDisabled: (() => { const el = $('epi-b-submit'); return el ? !!el.disabled : true; })(),
      },
      panelC: { shown: panelShown('epi-panel-c'), note: txt('epi-c-note') },
      rerun: { shown: panelShown('epi-rerun'), text: txt('epi-rerun') },
      result: { shown: panelShown('epi-result'), text: txt('epi-result') },
    },
  };
}

function apiChoose(optionId) {
  if (dlg && dlg.active) {
    if (selectDialogOptionById(optionId)) return true;
    if (/^[123]$/.test(String(optionId)) && selectDialogOptionByIndex(Number(optionId) - 1)) return true;
  }
  const run = engine && engine.run;
  if (run && run.choiceActive) {
    const opts = Array.isArray(run.choiceActive.choice.options) ? run.choiceActive.choice.options : [];
    const hit = opts.find((o) => String(o.value) === String(optionId)) || opts.find((o) => String(o.id) === String(optionId));
    if (hit) { resolveRaceChoice(hit.value, false); return true; }
    if (String(optionId) === '未答') { resolveRaceChoice(null, true); return true; }
    return false;
  }
  if (engine.phase === 'epitaph' && epi) {
    const v = String(optionId);
    if (v === 'A' || v === 'a') { onEpiBtnA(); return true; }
    if (v === 'B' || v === 'b') { onEpiBtnB(); return true; }
    if (v === 'C' || v === 'c') { onEpiBtnC(); return true; }
    if (epi.panel === 'A-confirm' && (v === 'yes' || v === String(epi.confirmYesId || 'yes'))) { confirmAYes(); return true; }
    if (epi.panel === 'A-confirm' && (v === 'no' || v === 'cancel')) { cancelEpiPanel(); return true; }
  }
  return false;
}
function apiStartChapter(x) {
  if (!engine) return false;
  let idx = -1;
  if (typeof x === 'number') idx = Math.floor(x);
  else {
    const s = String(x);
    idx = CHAPTERS.findIndex((c) => c && c.id === s);
    if (idx < 0 && /^\d+$/.test(s)) idx = Number(s);
  }
  if (!CHAPTERS.length || idx < 0 || idx >= CHAPTERS.length || !CHAPTERS[idx]) return false;
  engine.run = null;
  engine.aliasText = null;
  engine.voidCardTimer = 0;
  epi = null;
  clearRadioAll();
  clearDialog();
  hideStoryLayer();
  hideGoal();
  hideChoiceStrip();
  hideSilenceCard();
  hideVoidCard();
  hideOverlayAll();
  evq.length = 0;
  apiSetStoryPaused(true);
  enterChapterCard(idx);
  return true;
}
function apiRestartChapter() {
  if (!engine || !CHAPTERS.length) return false;
  const idx = engine.chapterIndex;
  resetInRaceVarsForVoid();
  persistSave();
  engine.run = null;
  engine.aliasText = null;
  engine.voidCardTimer = 0;
  epi = null;
  clearRadioAll();
  clearDialog();
  hideStoryLayer();
  hideOverlayAll();
  hideVoidCard();
  hideChoiceStrip();
  hideSilenceCard();
  hideGoal();
  evq.length = 0;
  apiSetStoryPaused(true);
  enterPreRace(idx);
  return true;
}
function apiClearSave() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      localStorage.removeItem(STATE_KEY());
      localStorage.removeItem(EPITAPH_KEY());
    }
  } catch (err) { /* ignore */ }
  save = cloneDefaultState();
  if (engine) engine.epitaph = null;
  return apiStartChapter(0);
}
function safeTick(dt) {
  if (!engine) return;
  try { tickCore(dt); }
  catch (err) { if (typeof console !== 'undefined' && console.error) console.error('[story] tick failed', err); }
}

function installHooks() {
  storyHook = {
    ready: false,
    version: 1,
    boot(g) { return bootStory(g || api()); },
    get phase() { return engine ? engine.phase : 'boot'; },
    get chapterId() { return chapterId(); },
    get sceneId() { return dlg ? dlg.sceneId : null; },
    getSave() { return clone(save); },
    getEpitaph() { return (engine && engine.epitaph) ? clone(engine.epitaph) : null; },
    getState() {
      const s = clone(save);
      return Object.assign({}, s, {
        save: s,
        run: runSnapshot(),
        phase: engine ? engine.phase : 'boot',
        chapterId: chapterId(),
        sceneId: dlg ? dlg.sceneId : null,
        clock: engine ? engine.clock : 0,
      });
    },
    getRun() { return runSnapshot(); },
    getRadioQueue() { return radioQueueSnapshot(); },
    getRadioLog() { return radio.log.slice(); },
    getDom() { return domSnapshot(); },
    advance() { return advanceDialog(); },
    choose(optionId) { return apiChoose(optionId); },
    ask(id) { return askOptional(id); },
    tick(dt) { return safeTick(dt); },
    startChapter(x) { return apiStartChapter(x); },
    restartChapter() { return apiRestartChapter(); },
    clearSave() { return apiClearSave(); },
  };
  if (typeof window !== 'undefined') {
    window.__story = storyHook;
    const g = api();
    if (g) {
      g.story = {
        get chapter() { return chapterId(); },
        get snapshot() { return storyHook.getState(); },
        get radioQueue() { return radioQueueSnapshot(); },
        tick(dt) { return safeTick(dt); },
        restartChapter() { return apiRestartChapter(); },
        jumpToChapter(id) { return apiStartChapter(id); },
      };
    }
  }
}

export async function bootStory(gameApi) {
  if (engine && engine.booted) return engine;
  engine = engine || {
    booted: false, domBound: false, phase: 'boot', chapterIndex: 0, clock: 0,
    attemptCounter: 0, run: null, epitaph: null, aliasText: null,
    voidCardTimer: 0, api: null, detach: null, unsubs: [],
  };
  const g = gameApi || api() || {};
  engine.api = g;
  engine.phase = 'boot';
  engine.clock = 0;

  // 载入存档 & 碑面
  save = normalizeSave(loadSaveRaw());
  engine.epitaph = loadEpitaph();
  // boot 时：ch4 / done 的 ask.name_asked 复位置 null（单趟值）
  if (save.chapter === 'ch4' || save.chapter === 'done') {
    if (save.ask) save.ask.name_asked = null;
  }
  let isDone = (save.chapter === 'done');
  let replayDone = false;
  let idx = isDone ? 0 : CHAPTERS.findIndex((c) => c && c.id === save.chapter);
  if (idx < 0) {
    idx = 0;
    if (!isDone && CHAPTERS[0]) save.chapter = CHAPTERS[0].id;
  }
  // 标题页章节选择：play.html?story=1&chapter=chN（只允许已解锁章节；ch0 永远可选）
  try {
    const urlChapter = new URLSearchParams(location.search).get('chapter');
    if (urlChapter) {
      const ui = CHAPTERS.findIndex((c) => c && c.id === urlChapter);
      const open = isDone || ui === 0 || (Array.isArray(save.unlocked && save.unlocked.chapters)
        && save.unlocked.chapters.includes(urlChapter));
      if (ui >= 0 && open) {
        idx = ui;
        engine.chapterIndex = ui;
        if (isDone) {
          replayDone = true;   // 保持 done 标记：只有点了章节卡的开始才真正写入 chN
        } else {
          save.chapter = urlChapter;
          persistSave();
        }
      }
    }
  } catch (err) { /* 非浏览器环境没有 location */ }
  engine.chapterIndex = idx;

  // attach story hook（stepGame 末尾 / 非 racing 帧 tick 各一次）
  if (typeof g.attachStory === 'function') {
    try { engine.detach = g.attachStory({ onTick: onGameTick }); }
    catch (err) { console.error('[story] attachStory failed', err); }
  }
  // 事件订阅（raceStart/split/overtake/overtaken/positionChange/railHit/finish）
  if (typeof g.on === 'function') {
    const types = ['raceStart', 'split', 'overtake', 'overtaken', 'positionChange', 'railHit', 'finish'];
    engine.unsubs = types.map((t) => {
      try { return g.on(t, (payload) => { evq.push({ type: t, payload }); }); }
      catch (err) { return null; }
    });
  }
  bindDomEvents();
  installHooks();
  evq.length = 0;

  // 路由
  if (save.chapter === 'done' && !replayDone) {
    engine.phase = 'done';
    if (save.ask) save.ask.name_asked = null;
    enterDone();
  } else {
    enterChapterCard(idx, { keepDone: replayDone });
    engine.replayKeepDone = replayDone;
    if (save.chapter === 'ch4' && save.ask) {
      save.ask.name_asked = null;
      persistSave();
    }
  }
  engine.booted = true;
  if (storyHook) storyHook.ready = true;
  syncModalInert();
  return engine;
}
