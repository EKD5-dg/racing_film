// web/story.js — 剧情模式纯数据 ES module（owner: story-data）
// 无 import、无 DOM、无副作用、无函数。
// 字段契约：contract §2（冻结符号名/字段名）；对白逐字取自 docs/story_mode/story_design.md §8（DOM）与 §7.4（赛中无线电）。
// 不包含【母本·不进运行】段落与 A 段「结算批母本（已播不重播）」行。

export const SAVE_KEYS = {
  state: 'akina_story_v1',
  epitaph: 'akina_story_epitaph'
};

// 角色表：portrait 固定路径；accent 主色（凯/岚/银狐/隼/玩家取设计稿 §3 车色，老周/封面/旁白为 UI 主题色）。
export const CHARACTERS = {
  cover: { id: 'cover', name: '封面', code: null, portrait: './assets/story/cover.jpg', accent: '#ffd21e' },
  laozhou: { id: 'laozhou', name: '老周', code: null, portrait: './assets/story/portrait_laozhou.jpg', accent: '#e0a040' },
  kai: { id: 'kai', name: '凯', code: 'BLUE', portrait: './assets/story/portrait_kai.jpg', accent: '#0a35b8' },
  lan: { id: 'lan', name: '岚', code: 'GREEN', portrait: './assets/story/portrait_lan.jpg', accent: '#1c9a5a' },
  yinhu: { id: 'yinhu', name: '银狐', code: 'SILVER', portrait: './assets/story/portrait_yinhu.jpg', accent: '#8a9198' },
  sun: { id: 'sun', name: '隼', code: 'VIOLET', portrait: './assets/story/portrait_sun.jpg', accent: '#6a2ea8' },
  narrator: { id: 'narrator', name: '旁白', code: null, portrait: null, accent: '#c9d1dc' },
  player: { id: 'player', name: '三号位', code: null, portrait: null, accent: '#a8000e' }
};

// 跨章状态变量表（字段按设计稿 §5.1/§5.5；unlocked 按 contract 统一为 { chapters, endings }）
// 每个叶子字段记录 values / initial / fallback；注：机台（pa）不在此表，由引擎按 who='pa' 渲染。
export const STATE_VARS = {
  version: {
    values: [1],
    initial: 1,
    fallback: 1
  },
  chapter: {
    values: ['ch0', 'ch1', 'ch2', 'ch3', 'ch4', 'done'],
    initial: 'ch0',
    fallback: 'ch0'
  },
  trust: {
    values: ['未定', '师承', '野路'],
    initial: '未定',
    fallback: '野路',
    note: '未定→按野路（非师承）兜底；ch0 赛前必选后锁定整夜；ch3 前不受作废影响'
  },
  ledger: {
    fee: {
      values: 'number（基础 2000；每记一次 railHit 扣 200）',
      initial: 2000,
      fallback: 2000,
      note: '章末单章报账 bill=200×本趟结账 railHit、fee=max(0,2000−bill) 仅格式化用；整夜总账看 railHits/nitro'
    },
    railHits: {
      values: 'integer ≥ 0（整夜累计重撞次数；仅结账趟采样）',
      initial: 0,
      fallback: 0
    },
    scrapes: {
      values: 'integer ≥ 0（整夜累计贴墙接触次数）',
      initial: 0,
      fallback: 0,
      note: '{scrapes} 单句取本趟 run.scrapes，不取本字段'
    },
    scrapeSec: {
      values: 'number ≥ 0（整夜累计贴墙秒数）',
      initial: 0,
      fallback: 0,
      note: '存档/QA 快照用；本版无台词消费'
    },
    perChapter: {
      values: 'number[5]（index 0..4 对应 ch0..ch4；每章结账趟 railHit 累加）',
      initial: [0, 0, 0, 0, 0],
      fallback: '缺失项按 0 补齐',
      note: 'ch4 含 D 趟与重跑趟，逐趟累加不洗账'
    },
    cleanChapters: {
      values: 'string[]（章 id，如 "ch0"）',
      initial: [],
      fallback: [],
      note: '仅统计：该章全部结账趟 railHit===0；ch4 需所有完赛趟零撞才保留；不参与判定'
    },
    nitro: {
      values: [null, 0, 1, 2, 3],
      initial: null,
      fallback: null,
      note: '首次踩响氮气的章索引（ch0–ch3）；ch4 不记；null 表示零氮气违约'
    },
    attempts: {
      values: 'integer[5] ≥ 0（每章章内重开次数）',
      initial: [0, 0, 0, 0, 0],
      fallback: '缺失项按 0 补齐',
      note: '作废（rail）/超时（timeout）/主动 R（manual）均 +1；结局 D 点再跑 attempts[4]+1'
    },
    lastVoid: {
      values: ['rail', 'timeout', 'manual', null],
      initial: [null, null, null, null, null],
      fallback: '缺失项按 null 补齐',
      note: '本章上一趟结束原因；0-L 仅 lastVoid[0]==="rail" 说「上趟撞的那几下」'
    },
    lastVoidAt: {
      values: 'number|null[5]（本章上一趟结束时的 roadLen）',
      initial: [null, null, null, null, null],
      fallback: '缺失项按 null 补齐',
      note: '2-14 仅在 lastVoidAt[2] !== null && lastVoidAt[2] < 3750 时播'
    }
  },
  kai: {
    k_face: {
      values: ['未定', '坦白', '嘴硬', '反问', '未答'],
      initial: '未定',
      fallback: '未答',
      note: 'ch1 970 m 直道非阻断三选一；4 秒超时写「未答」；未定→按未答兜底（回响变量，不改判定）'
    },
    beat_kai: {
      values: [null, true, false],
      initial: null,
      fallback: false,
      note: 'null→false（凯先到）；到达 2500 m 同帧采样 aiCars[0].z > −2500 && !aiCars[0].finished'
    }
  },
  lan: {
    lan_reply: {
      values: ['未定', '回怼', '装聋', '接梗', '未答'],
      initial: '未定',
      fallback: '未答',
      note: 'ch2 1830 m 直道非阻断三选一；4 秒超时写「未答」；未定→按未答兜底（回响变量，不改判定）'
    },
    beat_lan: {
      values: [null, true, false],
      initial: null,
      fallback: false,
      note: 'null→false（岚先到）；!(aiCars[2].finished && aiCars[2].finishTime < state.finishTime)'
    }
  },
  yin: {
    yin_deal: {
      values: ['未定', '接受', '假意接受', '当场拒绝'],
      initial: '未定',
      fallback: '当场拒绝',
      note: 'ch3 赛前必选三选一；赛前选择即刻持久化；重跑保留不重问；未定→按当场拒绝兜底'
    },
    yin_proved: {
      values: [null, true, false],
      initial: null,
      fallback: false,
      note: 'null→false；接受/假意：四门 26.0/50.0/68.1/88.00 全进（等号算过）；当场拒绝：state.pos===1'
    },
    yin_reveal: {
      values: [null, 'full', 'partial', 'none'],
      initial: null,
      fallback: 'none',
      derived: 'full = (yin_deal 为 接受或假意接受 && yin_proved) || (yin_deal 为 当场拒绝或未定 && state.pos===1)；partial = yin_deal 为 接受或假意接受 && !yin_proved；none = yin_deal 为 当场拒绝或未定 && !yin_proved（state.pos!==1）',
      note: '由 yin_deal × yin_proved（拒绝路径含 ch3 的 state.pos）派生；决定 ch3 翻表深度与结局 B 银狐见证台词'
    }
  },
  ask: {
    asks: {
      values: 'integer ≥ 0（累计带问句的〔可选追问〕点击次数）',
      initial: 0,
      fallback: 0,
      note: '点击即刻持久化；跨趟只增不减；〔可选支线〕不计入'
    },
    name_asked: {
      values: [null, true, false],
      initial: null,
      fallback: false,
      note: '单趟终章值：4-P 选问并二次确认→true；不问/取消→false；终章作废重跑或结局 D 再跑清回 null；null→按 false 兜底'
    }
  },
  unlocked: {
    chapters: {
      values: 'string[]（章 id）',
      initial: [],
      fallback: [],
      note: '已解锁章节（预留收集记录，不参与判定）'
    },
    endings: {
      values: ['A', 'B', 'C', 'D'],
      initial: [],
      fallback: [],
      note: '已解锁结局（预留收集记录，不参与判定）'
    }
  }
};

// akina_story_v1 初始存档结构（深拷贝来源；engine 不得直接改本对象）
export const DEFAULT_STATE = {
  version: 1,
  chapter: 'ch0',
  trust: '未定',
  ledger: {
    fee: 2000,
    railHits: 0,
    scrapes: 0,
    scrapeSec: 0,
    perChapter: [0, 0, 0, 0, 0],
    cleanChapters: [],
    nitro: null,
    attempts: [0, 0, 0, 0, 0],
    lastVoid: [null, null, null, null, null],
    lastVoidAt: [null, null, null, null, null]
  },
  kai: { k_face: '未定', beat_kai: null },
  lan: { lan_reply: '未定', beat_lan: null },
  yin: { yin_deal: '未定', yin_proved: null, yin_reveal: null },
  ask: { asks: 0, name_asked: null },
  unlocked: { chapters: [], endings: [] }
};

// 固定 UI 文案（contract §2.7 冻结键；aliasError 只冻结在 ENDINGS.B.aliasError）
export const UI_TEXT = {
  voidCard: '作废 · 这趟不算',
  goalTitle: '目标',
  continueLabel: '继续',
  chapterStart: '开始 · Enter',
  newNight: '重新开始一夜',
  rerunD: '再跑一趟（终章重来）',
  epitaphHeading: '最后一行',
  epitaphKicker: '终章 · 山神',
  epitaphTitle: '最后一行',
  epitaphSub: '山脚计时碑',
  emptyLine: '1:12.68　［　　　］',
  btnANameKnown: '替他落款：阿屿 1:12.68',
  btnANameUnknown: '替他落款：那个不能提的名字',
  btnB: '写上自己：输入 2–6 字代号',
  btnC: '留住空白：待下一个人',
  grayNote: '名字是从你嘴里问出来的，账记在你头上：你得替他把这一行填上',
  confirmPrompt: '问出这个名字，你就得替他守这一行，不能反悔',
  confirmYes: '确认落款',
  confirmNo: '再想想',
  submitB: '落款',
  submitC: '留住空白',
  epitaphEchoPrefix: '山脚碑上留着上一夜的字：',
  timeout: '未答'
};

// ============================================================================
// CHAPTERS：顺序 ch0..ch4
// 字段：id, order, kicker, title, fullTitle, card{tagline,cover,lines[]},
//       segment{startS,endS,startLabel,endLabel}, atmosphere, atmosphereLabel,
//       goal{type,label,hint,thresholds}, failRule{railHitMax,timeMax,voidCard,timeoutNote,restartHint},
//       reveal, predYin, thresholdTol, thresholds,
//       preRace:Scene, postRace{win,lose,void,coda}, silence, radios[]
// 条件 cond：对象=键间 AND；数组=多个对象间 OR（每个对象内部仍 AND）；空/缺省=true。
// 冻结 cond 键：trust, kFace, lanReply, yinDeal, yinReveal, lastVoidIs, voidReason,
//   beatKai, beatLan, yinProved, nameAsked, nitroUsed, ledgerClean, ledgerDirty, fullDelivered,
//   railCleanSoFar, kaiReveal, laozhouPraise, splitsGatesOk,
//   pos, posNot, asksMin, asksEq, railHitEq, railHitGt, railHitMin, railHitMax, ledgerRailHitsMin,
//   scrapesMin, attemptsMin, attemptsEq, attemptsLt, prevChRailHitsEq, lastVoidAtLt,
//   finishTimeLt, finishTimeLte, roadLenLt, roadLenMin, yinPredOutcome。
// ============================================================================
export const CHAPTERS = [
  // --------------------------------------------------------------------------
  // ch0 序章「三号位」 0 → 1250 m · 黄昏
  // --------------------------------------------------------------------------
  {
    id: 'ch0',
    order: 0,
    kicker: '序章',
    title: '三号位',
    fullTitle: '序章「三号位」',
    card: {
      tagline: '黄昏 · 暮色余温。把封在旧库多年的红车送到 1250 米。',
      cover: './assets/story/cover.jpg',
      lines: [
        '山上只管下山计时，上山路是给住户和运车走的，没有表。',
        '红车倒到发车格旁，机台认出旧牌，第 3 格亮起。'
      ]
    },
    segment: {
      startS: 0,
      endS: 1250,
      startLabel: 'START · 0 M',
      endLabel: 'FINISH · 1250 M'
    },
    atmosphere: 'dusk',
    atmosphereLabel: '黄昏 · 暮色余温',
    goal: {
      type: 'arrive',
      label: '到达 1250 m',
      hint: '不要求名次，到达即算过；到达优先于作废。',
      thresholds: null
    },
    failRule: {
      railHitMax: 4,
      timeMax: 90,
      voidCard: '作废 · 这趟不算',
      timeoutNote: '超过 90 秒，练车窗口关闭',
      restartHint: '倒回发车格，这趟不算。'
    },
    reveal: '数字：山脚修车铺墙上有一块停在 1:12.68 的旧码表——老周只说数字，不说名字、不说来历。',
    predYin: null,
    thresholdTol: null,
    thresholds: null,
    preRace: {
      id: '0-P',
      lines: [
        { who: 'narrator', text: '黄昏。你骑小踏板上山，替老周把封在旧库多年的红车开下去。' },
        { who: 'narrator', text: '旧牌被机台认出来。第三格亮起。' },
        // 下一趟赛前追加（0-L；attempts[0] ≥ 1 时 DOM 插入）
        { who: 'laozhou', text: '上趟撞的那几下，等你把车送到再算。', cond: { attemptsMin: 1, lastVoidIs: 'rail' } },
        { who: 'laozhou', text: '上趟不算。这趟把车送到再算。', cond: { attemptsMin: 1, lastVoidIs: ['timeout', 'manual'] } },
        { who: 'lan', text: '又一趟？这格倒是跟你挺熟。', cond: { attemptsMin: 1 } },
        { who: 'laozhou', text: '这次盯住 800M 牌。收油，门架前交速度。', cond: { attemptsMin: 2 } },
        { who: 'laozhou', text: '门架前把速度交出去，一把打过弯心。', cond: { attemptsMin: 2 } },
        { who: 'laozhou', text: '小子，听得到就应一声。车不归第三格，可这块牌归。' },
        { who: 'player', text: '听得到。' },
        { who: 'laozhou', text: '跑腿费两千。重撞一次护栏，扣两百。' },
        { who: 'laozhou', text: '别踩那罐氮气。到山脚，交钥匙就走。' },
        { who: 'laozhou', text: '别把名字写上报。' },
        { who: 'laozhou', text: '发卡弯里，刹车比油门值钱。重撞一次，记一笔。' },
        { who: 'narrator', text: '同排左道的绿车降下车窗。' },
        { who: 'lan', text: '三号位？这格可从来不是给新人的。' },
        { who: 'narrator', text: '车窗升回去。无线电回到老周手里。' },
        { who: 'laozhou', text: '发卡弯入口前，你要照我的刹车点跑，还是按自己的野路子跑？' }
      ],
      choice: {
        id: 'trust',
        var: 'trust',
        required: true,
        skipIfSet: true,
        options: [
          {
            id: 'A',
            label: '照老周的刹车点跑',
            value: '师承',
            playerLine: '照你的点踩。',
            lines: [
              { who: 'laozhou', text: '行。800M 牌一过，收油。门架前把速度交出去。' },
              { who: 'laozhou', text: '我只说一遍。弯心前记不住，就拿护栏记。' },
              { who: 'player', text: '记住了。' },
              { who: 'lan', text: '哟，修车铺收了个乖徒弟。' }
            ]
          },
          {
            id: 'B',
            label: '按自己的野路子跑',
            value: '野路',
            playerLine: '我按自己的路跑。',
            lines: [
              { who: 'laozhou', text: '野可以。先说好：车是铁，人是肉。' },
              { who: 'laozhou', text: '撞一次两百。别把修车铺的夜宵钱撞出来。' },
              { who: 'player', text: '放心，我有数。' },
              { who: 'laozhou', text: '有数最好。弯心前收油，别等看见门架才踩。' },
              { who: 'lan', text: '口气不小。行，我等着看。' }
            ]
          }
        ]
      },
      afterChoice: [],
      optional: [
        {
          id: 'ask_car_owner',
          label: '车里原来是谁的？',
          kind: 'ask',
          lines: [
            { who: 'player', text: '老周，车里原来是谁的？' },
            { who: 'laozhou', text: '别问。车是红车，你是送车的。' },
            { who: 'laozhou', text: '问多了，手脚会慢。' },
            { who: 'player', text: '……行。' },
            { who: 'narrator', text: '无线电里只剩电流声。他没再开口。' }
          ]
        }
      ]
    },
    postRace: {
      win: {
        id: '0-W',
        lines: [
          { who: 'laozhou', text: '车是铁，人是肉。下次少撞一下。', cond: { railHitGt: 0, nitroUsed: false } },
          { who: 'laozhou', text: '小子，别松劲。钥匙还没到我手里。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      lose: null,
      void: {
        id: '0-L',
        lines: [
          { who: 'narrator', text: '停表声。无线电里只剩怠速和山风。' },
          { who: 'laozhou', text: '停表。车是铁，人是肉——你这不叫送车，叫拆车。' },
          { who: 'laozhou', text: '倒回发车格。这趟不算。' },
          { who: 'narrator', text: '机台重新亮灯。账本背面，多了一道趟数。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      coda: {
        id: '0-Coda',
        lines: [
          { who: 'narrator', text: '山脚修车铺。老周合上账本，抬头看了一眼墙上的旧码表。' },
          { who: 'narrator', text: '表停着。1:12.68。' },
          { who: 'laozhou', text: '……' },
          { who: 'narrator', text: '他没说那是什么表，也没说那个时间是谁的。' },
          { who: 'narrator', text: '你本来只想拿工钱，顺带听老周说一句「这趟干得不错」——让他别再只把你当看铺子的伙计。' },
          { who: 'narrator', text: '老周没说下班。机台在 880 米 HAIRPIN ZONE 门架下，又亮了一次灯。八台车沿上山路慢慢倒回去，机台在门架前摆出翻趟格。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      }
    },
    silence: null,
    radios: [
      { id: '0-01', trigger: 'start', who: 'laozhou', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0 }, text: '小子，走。脚上收着点，我在山脚等你把车交回来。' },
      { id: '0-02', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 760, cond: { attemptsMin: 2 }, text: '800M 牌前收油；门架前把速度交出去，一把打过弯心。' },
      { id: '0-03', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 760, cond: { attemptsLt: 2, trust: '师承' }, text: '看右侧 800M 牌，收油；门架前把速度交出去。' },
      { id: '0-04', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 760, cond: { attemptsLt: 2, trust: ['野路', '未定'] }, text: '弯心前收油。别等看见门架才踩。' },
      { id: '0-05', trigger: 'gate', who: 'lan', priority: 'low', atS: 880, cond: { railHitEq: 0 }, text: '门架上写着呢——发卡弯。别把它当路牌看。' },
      { id: '0-06', trigger: 'overtake', who: 'laozhou', priority: 'normal', targetAi: null, passOrdinal: 1, cond: { roadLenLt: 800 }, text: '脚有劲是好事。可发卡弯不认马力，认刹车点。' },
      { id: '0-07', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 1, mergeRail: true, text: '第一笔，两百。铁碰铁要花钱。' },
      { id: '0-08', trigger: 'rail', who: 'lan', priority: 'normal', railMin: 2, railMax: 2, mergeRail: true, text: '两下了啊三号位，修车铺今晚加菜。' },
      { id: '0-09', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 2, railMax: 2, mergeRail: true, text: '第二笔。' },
      { id: '0-10', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 3, railMax: 3, mergeRail: true, text: '第三笔，六百。再碰一下，这趟就白跑。' },
      { id: '0-11', trigger: 'railContact', who: 'laozhou', priority: 'normal', contactSec: 0.5, noRailHit: true, text: '车在蹭墙。账上没这一笔，表上有。' },
      { id: '0-12', trigger: 'nitro', who: 'laozhou', priority: 'normal', text: '……那罐气，我记下了。' },
      { id: '0-13', trigger: 'nitro', who: 'lan', priority: 'low', trailing: true, text: '哟，油门没学会先学会烧钱了。' },
      { id: '0-14', trigger: 'split25', who: 'narrator', priority: 'high', text: '机台：1250 米，{T25}，第 {pos} 位。' },
      { id: '0-15', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { railHitEq: 0, nitroUsed: false }, text: '手上干净，工钱照给。两千。' },
      { id: '0-16', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { railHitEq: 0, nitroUsed: true }, text: '车没磕，工钱照给。两千。' },
      { id: '0-17', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { railHitGt: 0 }, text: '{railHit} 笔，{bill}。两千减 {bill}，剩 {fee}——自己算。' },
      { id: '0-18', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { nitroUsed: true }, text: '外加一条：气，你踩了。' },
      { id: '0-18S', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { scrapesMin: 1 }, text: '墙上蹭过 {scrapes} 下，表上记着。' },
      { id: '0-19', trigger: 'finish', who: 'lan', priority: 'normal', text: '才到 1250，别急着高兴。' }
    ]
  },

  // --------------------------------------------------------------------------
  // ch1 第一章「蓝色幽灵」 880 → 2500 m · 夜 / 冷蓝
  // --------------------------------------------------------------------------
  {
    id: 'ch1',
    order: 1,
    kicker: '第一章',
    title: '蓝色幽灵',
    fullTitle: '第一章「蓝色幽灵」',
    card: {
      tagline: '夜 / 冷蓝——老周把这一段叫蓝色幽灵的地盘。',
      cover: './assets/story/cover.jpg',
      lines: [
        '880 米 HAIRPIN ZONE 门架下，机台用锥桶和旧白线摆出一组翻趟格，重新亮灯。',
        '从翻趟格出发，到 2500 米：抢在凯前面。'
      ]
    },
    segment: {
      startS: 880,
      endS: 2500,
      startLabel: '翻趟格 · 880 M',
      endLabel: 'FINISH · 2500 M'
    },
    atmosphere: 'night-blue',
    atmosphereLabel: '夜 / 冷蓝',
    goal: {
      type: 'beat_kai',
      label: '抢在凯前面到达 2500 m',
      hint: '首次到达 2500 m 的那一帧，凯还没到线（未完赛）；同帧到达算凯先到。',
      thresholds: null
    },
    failRule: {
      railHitMax: 5,
      timeMax: 90,
      voidCard: '作废 · 这趟不算',
      timeoutNote: '超过 90 秒，停表',
      restartHint: '倒回 880 门架下，重来。这趟不算。'
    },
    reveal: '一句话：凯知道 1:12.68，把它当作挂在碑上压着所有冠军的标尺；没有冲线，没有碑。',
    predYin: null,
    thresholdTol: null,
    thresholds: null,
    preRace: {
      id: '1-P',
      lines: [
        { who: 'narrator', text: '八台车沿上山路慢慢倒回 880 米门架前。机台用锥桶和旧白线摆出一组翻趟格，重新亮灯。' },
        { who: 'narrator', text: '老周把这一段叫蓝色幽灵的地盘。' },
        // 下一趟赛前追加（1-L2；attempts[1] ≥ 1 时 DOM 插入）
        { who: 'laozhou', text: '凯没停。他每一趟都当第一趟跑。', cond: { attemptsMin: 1 } },
        { who: 'lan', text: '刹车点看弯外那排箭头牌。箭头不会跑。', cond: { attemptsMin: 1 } },
        { who: 'laozhou', text: '上一趟的账先记着——980 米收油，弯心前别抢方向。', cond: { attemptsMin: 1, trust: '师承' } },
        { who: 'laozhou', text: '野路子可以，但弯心前得收油。980 米先松油门，别等看见牌。', cond: { attemptsMin: 1, trust: ['野路', '未定'] } },
        { who: 'laozhou', text: '小子，发卡弯里，刹车点我只讲一次。', cond: { trust: '师承' } },
        { who: 'laozhou', text: '你的野路子可以，但弯心前得收油。', cond: { trust: ['野路', '未定'] } },
        { who: 'laozhou', text: '撞一次，还是两百。' },
        { who: 'kai', text: '这台红车以前不归你开。' },
        { who: 'kai', text: '碑上那行 1:12.68，也不归你追。' },
        { who: 'player', text: '1:12.68？' },
        { who: 'laozhou', text: '别追那个数字。先看路。' },
        { who: 'lan', text: '幽灵跟你说话呢三号位——他一年说的话没我一场多。' },
        { who: 'laozhou', text: '五个发卡弯，你打算拿几个去撞？' }
      ],
      choice: {
        id: 'ch1_flavor',
        var: null,
        required: true,
        options: [
          {
            id: 'A',
            label: '一个都不撞',
            value: 'A',
            playerLine: '一个都不撞。',
            lines: [
              { who: 'laozhou', text: '话说前头。凯一个都不撞，所以他还在你前面。' },
              { who: 'lan', text: '学幽灵？行啊，先学会不碰墙再说。' },
              { who: 'laozhou', text: '手上干净，比嘴上干净值钱。' },
              { who: 'player', text: '……知道了。' }
            ]
          },
          {
            id: 'B',
            label: '撞了，我认账',
            value: 'B',
            playerLine: '撞了，我认账。',
            lines: [
              { who: 'laozhou', text: '行。认账就行。钱从两千里面扣。' },
              { who: 'lan', text: '有骨气。账本也是这么想的。' },
              { who: 'laozhou', text: '别光认账。弯心前收油，少撞一次是一回。' }
            ]
          }
        ]
      },
      afterChoice: [],
      optional: [
        {
          id: 'side_blue_car',
          label: '看一眼前排那台蓝车',
          kind: 'side',
          lines: [
            { who: 'narrator', text: '蓝车停在首排。金色细条、高直柱尾翼、贯穿尾灯。' },
            { who: 'laozhou', text: '凯的极速全场最低，却总在第一个到弯心。他靠的不是快，是不错。' }
          ]
        }
      ]
    },
    postRace: {
      win: {
        id: '1-W',
        lines: [
          { who: 'laozhou', text: '手上还干净。这脚刹车值钱。', cond: { railHitEq: 0, nitroUsed: false } },
          { who: 'laozhou', text: '这一趟，算你脚上有数。', cond: { railHitEq: 0, nitroUsed: false } },
          { who: 'laozhou', text: '车没磕，这脚刹车值钱。', cond: { railHitEq: 0, nitroUsed: true } },
          { who: 'narrator', text: '他没再说别的，把账本收进口袋。', cond: { railHitEq: 0 } },
          { who: 'laozhou', text: '车是铁，人是肉。', cond: { railHitGt: 0, nitroUsed: false } },
          { who: 'laozhou', text: '先别管钱。把上段十七个弯跑明白。', cond: { railHitGt: 0 } },
          { who: 'narrator', text: '老周合上账本，手多顿了一下。' },
          { who: 'narrator', text: '2500 米终点旁，银狐的方向盘上压着一张印了四列的配速表（1250 / 2500 / 3750 / 终点），他往你那一行打了个勾。' },
          { who: 'lan', text: '哟，幽灵今天话多了？三号位，别飘。' }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_kai_time',
            label: '凯为什么知道这个时间？',
            kind: 'ask',
            lines: [
              { who: 'player', text: '老周，凯为什么知道那个时间？' },
              { who: 'laozhou', text: '……前面第三个弯外侧有砂。下山注意。' },
              { who: 'narrator', text: '他把账本塞回口袋，没再往下说。' }
            ]
          }
        ]
      },
      lose: {
        id: '1-L1',
        lines: [
          { who: 'laozhou', text: '2500 米，你晚了一步。' },
          { who: 'narrator', text: '账本合上。蓝车的尾灯已经进了上段。' },
          { who: 'narrator', text: '2500 米终点旁，银狐的方向盘上压着一张印了四列的配速表（1250 / 2500 / 3750 / 终点），他往你那一行打了个勾。' },
          { who: 'lan', text: '幽灵不等人，但也没走远。下段见。' }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_kai_time',
            label: '凯为什么知道这个时间？',
            kind: 'ask',
            lines: [
              { who: 'player', text: '老周，凯为什么知道那个时间？' },
              { who: 'laozhou', text: '……前面第三个弯外侧有砂。下山注意。' },
              { who: 'narrator', text: '他把账本塞回口袋，没再往下说。' }
            ]
          }
        ]
      },
      void: {
        id: '1-L2',
        lines: [
          { who: 'narrator', text: '停表声。无线电里，凯的引擎声由近拉远。' },
          { who: 'laozhou', text: '别追他尾灯了。你连自己的线都没了。' },
          { who: 'laozhou', text: '倒回 880 门架下，重来。这趟不算。' },
          { who: 'narrator', text: '机台重新亮灯。凯没停。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      coda: null
    },
    silence: null,
    radios: [
      { id: '1-01', trigger: 'start', who: 'laozhou', priority: 'normal', minTime: 1.8, text: '小子，走。第 1 个弯就在眼前，收油。' },
      { id: '1-02', trigger: 'gate', who: 'kai', priority: 'high', atS: 970, cond: { kFace: '未定' }, onceKey: 'kaiQuestion', text: '出弯了。趁直道答我——你替谁开这台车。',
        choice: {
          id: 'k_face',
          var: 'kai.k_face',
          timeoutSec: 4,
          timeoutValue: '未答',
          options: [
            { value: '坦白', label: '坦白：替老周送车', playerLine: '替老周送车。送到山脚就交钥匙。' },
            { value: '嘴硬', label: '嘴硬：车在我手里，就是替我开', playerLine: '车在我手里，就是替我开。' },
            { value: '反问', label: '反问：你先说你替谁开', playerLine: '你先说，你替谁开。' }
          ]
        }
      },
      { id: '1-03', trigger: 'choice', who: 'kai', priority: 'high', cond: { kFace: '坦白' }, text: '车是别人的。脚呢？脚要是也是别人的，2500 米之前你就会自己让开。' },
      { id: '1-04', trigger: 'choice', who: 'kai', priority: 'high', cond: { kFace: '嘴硬' }, text: '好。到山脚之前，你最好一直是这么想的。' },
      { id: '1-05', trigger: 'choice', who: 'kai', priority: 'high', cond: { kFace: '反问' }, text: '我替那行 1:12.68 开。追上我，你就有资格问第二遍。' },
      { id: '1-05U', trigger: 'choice', who: 'kai', priority: 'high', cond: { kFace: '未答' }, text: '不答？行。到山脚之前，想清楚你替谁开。' },
      { id: '1-06', trigger: 'choice', who: 'laozhou', priority: 'normal', cond: { kFace: ['坦白', '嘴硬', '反问'], trust: '师承' }, text: '想清楚就好。收油，看弯心。' },
      { id: '1-06U', trigger: 'choice', who: 'laozhou', priority: 'normal', cond: { kFace: '未答', trust: '师承' }, text: '没答也行。先过弯，看路。' },
      { id: '1-07', trigger: 'choice', who: 'laozhou', priority: 'normal', cond: { kFace: ['坦白', '嘴硬', '反问'], trust: ['野路', '未定'] }, text: '嘴上怎么说都行，别让车替你认。' },
      { id: '1-07U', trigger: 'choice', who: 'laozhou', priority: 'normal', cond: { kFace: '未答', trust: ['野路', '未定'] }, text: '不吭声也行。别让车替你认。' },
      { id: '1-08', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 980, text: '1000M 牌前收油。下一个弯，方向反着打。' },
      { id: '1-09', trigger: 'split25', who: 'narrator', priority: 'high', text: '机台：1250 米，{T25}，第 {pos} 位。' },
      { id: '1-10', trigger: 'gate', who: 'lan', priority: 'low', atS: 1500, text: 'HAIRPIN 4 都到头顶了，幽灵的尾灯还没影？正常。' },
      { id: '1-11', trigger: 'gate', who: 'narrator', priority: 'normal', atS: 1744, text: '机台：1744 米通过，发卡弯区结束。' },
      { id: '1-12', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 1744, text: '发卡弯跑完了。上段十七个弯，比的是谁先松油门。' },
      { id: '1-13', trigger: 'gate', who: 'kai', priority: 'normal', atS: 1744, gap: { ai: 0, mode: 'abs', op: '<', m: 12 }, text: '你现在追的是我，还是那行数字？' },
      { id: '1-14', trigger: 'gate', who: 'kai', priority: 'normal', afterS: 880, gap: { ai: 0, mode: 'playerBehind', op: '>=', m: 25 }, text: '你追的是那行数字，还是我？' },
      { id: '1-15', trigger: 'overtake', who: 'kai', priority: 'normal', targetAi: 0, passOrdinal: 1, text: '……有点意思。' },
      { id: '1-16', trigger: 'overtake', who: 'laozhou', priority: 'normal', targetAi: 0, passOrdinal: 1, text: '追上不算赢，稳住才算。' },
      { id: '1-17', trigger: 'overtaken', who: 'laozhou', priority: 'normal', targetAi: 0, passOrdinal: 1, text: '他在你前面了。别盯尾灯，看他什么时候收油。' },
      { id: '1-18', trigger: 'place', who: 'lan', priority: 'low', placePos: 1, cond: { roadLenLt: 2500 }, text: '三号位冲到第一了？先别飘，2500 米才算数。' },
      { id: '1-19', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 4, mergeRail: true, text: '第 {railHit} 笔，两百。' },
      { id: '1-20', trigger: 'rail', who: 'lan', priority: 'normal', railMin: 2, railMax: 2, text: '幽灵一个发卡弯不碰，你两个弯碰两下——他是一台机器吧？' },
      { id: '1-21', trigger: 'railContact', who: 'lan', priority: 'normal', contactSec: 0.6, noRailHit: true, text: '贴墙走不记账，可慢下来的秒数都记在表上。' },
      { id: '1-22', trigger: 'nitro', who: 'laozhou', priority: 'normal', text: '那罐气，我记下了。到 2500 米一起算。' },
      { id: '1-22B', trigger: 'gate', who: 'lan', priority: 'normal', atS: 2100, gap: { ai: 0, mode: 'playerBehind', op: '>', m: 10 }, text: '你是想赢他，还是只想别被他甩掉？' },
      { id: '1-23', trigger: 'split50', who: 'narrator', priority: 'high', text: '机台：2500 米，{T50}，第 {pos} 位。' },
      { id: '1-24', trigger: 'finish', who: 'kai', priority: 'high', cond: { beatKai: true }, text: '……2500 米，你比我早到。弯心那几步不算数，山脚见。' },
      { id: '1-25', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: true, railHitEq: 0, nitroUsed: false }, text: '2500 米，你比蓝车先到。手上干净——别追那个数字。' },
      { id: '1-26', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: true, railHitEq: 0, nitroUsed: true }, text: '2500 米，你比蓝车先到。车没磕——别追那个数字。' },
      { id: '1-27', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: true, railHitGt: 0 }, text: '2500 米，你比蓝车先到。账照记：{railHit} 笔，{bill}。别追那个数字。' },
      { id: '1-28', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: true, nitroUsed: true }, text: '气，你踩了。到山脚一起算。' },
      { id: '1-29', trigger: 'finish', who: 'kai', priority: 'high', cond: { beatKai: false }, text: '第一只是没犯错的结果——山脚见。' },
      { id: '1-30', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: false }, text: '你追的是尾灯，不是路。上段十七个弯，下趟跑明白。' },
      { id: '1-31', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: false, railHitGt: 0 }, text: '账照记：{railHit} 笔，{bill}。' },
      { id: '1-32', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: false, nitroUsed: true }, text: '气，你踩了。到山脚一起算。' },
      { id: '1-33', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { beatKai: false, railHitEq: 0, nitroUsed: false }, text: '车是干净的，路没赢。两码事。' },
      { id: '1-25S', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { scrapesMin: 1 }, text: '墙上蹭过 {scrapes} 下，表上记着。' }
    ]
  },
  // --------------------------------------------------------------------------
  // ch2 第二章「毒舌的岚」 1780 → 5000 m · 夜 / 绿
  // --------------------------------------------------------------------------
  {
    id: 'ch2',
    order: 2,
    kicker: '第二章',
    title: '毒舌的岚',
    fullTitle: '第二章「毒舌的岚」',
    card: {
      tagline: '夜 / 绿——上段十七个弯，尽头是沟渠弯和计时碑。',
      cover: './assets/story/cover.jpg',
      lines: [
        '1780 米，第 5 个发卡弯出口后的直道：机台摆了翻趟格，重新亮灯。',
        '这是今夜第一次要一路下到山脚。'
      ]
    },
    segment: {
      startS: 1780,
      endS: 5000,
      startLabel: '翻趟格 · 1780 M',
      endLabel: 'FINISH · 5000 M'
    },
    atmosphere: 'night-green',
    atmosphereLabel: '夜 / 绿',
    goal: {
      type: 'beat_lan',
      label: '别让岚先冲线',
      hint: '冲线时岚还没到，或与你同帧到达；岚先到不算作废，照常进入下一章。',
      thresholds: null
    },
    failRule: {
      railHitMax: 6,
      timeMax: 170,
      voidCard: '作废 · 这趟不算',
      timeoutNote: '超过 170 秒，山脚机台关闸',
      restartHint: '倒回 1780 直道，重来。这趟不算账。'
    },
    reveal: '事实：第一次站在山脚终点，第一次亲眼看见空碑；岚在 3750 m 亮出秘密。',
    predYin: 57.50,
    thresholdTol: 0.5,
    thresholds: null,
    preRace: {
      id: '2-P',
      lines: [
        { who: 'narrator', text: '八台车沿上山路倒回第 5 个发卡弯出口。机台在直道上摆了翻趟格，重新亮灯。' },
        { who: 'narrator', text: '上段十七个弯，尽头是沟渠弯和计时碑。' },
        // 下一趟赛前追加（2-L2；attempts[2] ≥ 1 时 DOM 插入）
        { who: 'yinhu', text: '样本作废，重采。', cond: { attemptsMin: 1 } },
        { who: 'laozhou', text: '减一点速度。弯心前收油。', cond: { attemptsMin: 1 } },
        { who: 'laozhou', text: '{laozhouCall}，上段十七个弯。弯心别贪快。' },
        { who: 'laozhou', text: '刹车点照发卡弯的规矩来。弯心前收油。', cond: { trust: '师承' } },
        { who: 'laozhou', text: '这条上段适合你的野路子——但别把护栏当路肩。', cond: { trust: ['野路', '未定'] } },
        { who: 'yinhu', text: '今夜 SILVER。这趟，预言 0:57.50。' },
        { who: 'yinhu', text: '误差超过 0.5 秒，记我一笔。' },
        { who: 'lan', text: '上段十七个弯，我记性比记分板好。' },
        { who: 'lan', text: '你超一次、被超一次、撞一下、烧空一次气——' },
        { who: 'lan', text: '我都能编成段子。' },
        { who: 'laozhou', text: '下到山脚把钥匙交给我。路上岚说什么，当电台杂音。' },
        { who: 'lan', text: '老周你说谁杂音？' },
        { who: 'laozhou', text: '……看路。' }
      ],
      choice: null,
      afterChoice: [],
      optional: [
        {
          id: 'side_silver_car',
          label: '看一眼前面的银车',
          kind: 'side',
          lines: [
            { who: 'narrator', text: '银灰、无尾翼、车顶进气口、四圆尾灯、中置双出；他连发车都在看你的前轮。' }
          ]
        }
      ]
    },
    postRace: {
      win: {
        id: '2-W',
        lines: [
          // 老周山脚结账（按账本四种组合）
          { who: 'laozhou', text: '{laozhouCall}，到了。手上干净，工钱照给。', cond: { railHitEq: 0, nitroUsed: false } },
          { who: 'laozhou', text: '{laozhouCall}，到了。车没磕，气你踩了。账记着。', cond: { railHitEq: 0, nitroUsed: true } },
          { who: 'laozhou', text: '账照记：重撞 {railHit} 笔，{bill}。', cond: { railHitGt: 0 } },
          { who: 'laozhou', text: '气踩没踩，车早告诉我了。', cond: { railHitGt: 0, nitroUsed: true } },
          { who: 'laozhou', text: '墙上蹭了 {scrapes} 下，表上记着。', cond: { scrapesMin: 1 } },
          { who: 'laozhou', text: '钥匙拿来。', cond: { railHitEq: 0 } },
          { who: 'laozhou', text: '数先记着。钥匙拿来。', cond: { railHitGt: 0 } },
          { who: 'laozhou', text: '这趟，车开得像个样子。', cond: { laozhouPraise: true } },
          { who: 'narrator', text: '山脚终点。灯下立着计时碑，最后一行刻痕很浅。' },
          { who: 'narrator', text: '1:12.68。名字位空着，像刻的人停了刀。' },
          { who: 'narrator', text: '你忽然想——以后这块碑上，会不会也有一行，是你自己起的名字，而不是「三号位」？' },
          { who: 'player', text: '老周，那行 1:12.68，是谁的？' },
          { who: 'laozhou', text: '……前面第三个弯外侧有砂。' },
          { who: 'laozhou', text: '下山注意。' },
          { who: 'narrator', text: '他伸手要钥匙，又收了回去。' },
          { who: 'laozhou', text: '……再跑一趟。' },
          { who: 'lan', text: '这山越来越安静了。' },
          { who: 'narrator', text: '银狐站在碑外，隔着镜片只看名字那一格空白。' }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_knife_stopped',
            label: '刻的人为什么停手？',
            kind: 'ask',
            lines: [
              { who: 'narrator', text: '你凑近看那行浅刻。1:12.68 的刻痕比上面几行都浅，名字位空着，像刻的人停刀了。' },
              { who: 'player', text: '刻的人为什么停手？' },
              { who: 'laozhou', text: '……碑座下面有砂。站远点。' },
              { who: 'narrator', text: '他把手电挪开了。' }
            ]
          }
        ]
      },
      lose: {
        id: '2-L1',
        lines: [
          { who: 'narrator', text: '冠军席上，岚把车熄了火，没下车。' },
          { who: 'laozhou', text: '{laozhouCall}，到了。账本上的数，我记着。' },
          { who: 'laozhou', text: '重撞 {railHit} 笔，{bill}。', cond: { railHitGt: 0 } },
          { who: 'laozhou', text: '气，你踩了。', cond: { nitroUsed: true } },
          { who: 'laozhou', text: '车上干净。', cond: { railHitEq: 0, nitroUsed: false } },
          { who: 'laozhou', text: '墙上蹭了 {scrapes} 下，表上记着。', cond: { scrapesMin: 1 } },
          { who: 'laozhou', text: '这趟，车开得像个样子。', cond: { laozhouPraise: true } },
          { who: 'narrator', text: '你第一次亲眼看见那块碑。1:12.68，浅刻，名字位空着。' },
          { who: 'narrator', text: '你忽然想——以后这块碑上，会不会也有一行，是你自己起的名字，而不是「三号位」？' },
          { who: 'player', text: '那行字是谁的？' },
          { who: 'narrator', text: '他伸手要钥匙，又收了回去。' },
          { who: 'laozhou', text: '……再跑一趟。' },
          { who: 'lan', text: '这山越来越安静了。' },
          { who: 'narrator', text: '银狐站在碑外，只看名字那一格空白。' }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_knife_stopped',
            label: '刻的人为什么停手？',
            kind: 'ask',
            lines: [
              { who: 'narrator', text: '你凑近看那行浅刻。1:12.68 的刻痕比上面几行都浅，名字位空着，像刻的人停刀了。' },
              { who: 'player', text: '刻的人为什么停手？' },
              { who: 'laozhou', text: '……碑座下面有砂。站远点。' },
              { who: 'narrator', text: '他把手电挪开了。' }
            ]
          }
        ]
      },
      void: {
        id: '2-L2',
        lines: [
          { who: 'narrator', text: '停表声。绿车怠速从旁边经过。' },
          { who: 'lan', text: '喂喂，撞六下了，车都要散架了——老周，你还不喊停？' },
          { who: 'laozhou', text: '倒回 1780 直道，重来。这趟不算账。' },
          { who: 'narrator', text: '机台重新亮灯。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      coda: null
    },
    silence: null,
    radios: [
      { id: '2-01', trigger: 'start', who: 'lan', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0, kFace: '坦白' }, text: '替老周送车的那位？送车送到我地盘上了。' },
      { id: '2-02', trigger: 'start', who: 'lan', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0, kFace: '嘴硬' }, text: '哟，『替我开』的那位——那你倒是开快点啊。' },
      { id: '2-03', trigger: 'start', who: 'lan', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0, kFace: '反问' }, text: '听说你问幽灵『你替谁开』？笑死，你们俩一个比一个能装。' },
      { id: '2-01U', trigger: 'start', who: 'lan', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0, kFace: ['未答', '未定'] }, text: '上回问你替谁开，你连嘴都没张。行，先跑给我看。' },
      { id: '2-04', trigger: 'start', who: 'lan', priority: 'low', trailing: true, minTime: 1.8, cond: [{ attemptsEq: 0, prevChRailHitsEq: 0 }, { attemptsEq: 0, beatKai: true }], text: '听说你手还挺干净？上段我专治这个。' },
      { id: '2-05', trigger: 'start', who: 'lan', priority: 'normal', minTime: 1.8, cond: { attemptsMin: 1 }, text: '又一趟？行啊，我等你跑到会拐弯为止。' },
      { id: '2-05Q', trigger: 'gate', who: 'lan', priority: 'high', atS: 1830, minTime: 4.5, needsOpeningDone: true, cond: { lanReply: ['未定'] }, onceKey: 'lanChoice', text: '三号位，上段打算怎么跑？先答我一句——别装死。',
        choice: {
          id: 'lan_reply',
          var: 'lan.lan_reply',
          timeoutSec: 4,
          timeoutValue: '未答',
          options: [
            { value: '回怼', label: '回怼', playerLine: '你记性这么好，怎么没记住自己上次第几？' },
            { value: '装聋', label: '装聋', playerLine: '你没回话，只踩了一脚油门。' },
            { value: '接梗', label: '接梗', playerLine: '行，下个弯我撞得有点节奏感，你给配个拍子。' }
          ]
        }
      },
      { id: '2-05A', trigger: 'choice', who: 'lan', priority: 'high', cond: { lanReply: '回怼' }, text: '……行，嘴还挺硬。今晚让你记住我第几。' },
      { id: '2-05B', trigger: 'choice', who: 'lan', priority: 'high', cond: { lanReply: '装聋' }, text: '装聋的。' },
      { id: '2-05C', trigger: 'choice', who: 'lan', priority: 'high', cond: { lanReply: '接梗' }, text: '有点意思。' },
      { id: '2-05D', trigger: 'choice', who: 'lan', priority: 'high', cond: { lanReply: '未答' }, text: '连嘴都懒得动？行，三号位，我当你还没想好。' },
      { id: '2-06', trigger: 'split50', who: 'narrator', priority: 'high', text: '机台：2500 米，分段用时 {T50}。' },
      { id: '2-07', trigger: 'split50', who: 'lan', priority: 'normal', cond: { railHitEq: 0 }, text: '2500 米，一下没撞？行，那我得换个损法。' },
      { id: '2-08', trigger: 'split50', who: 'lan', priority: 'normal', cond: { railHitGt: 0 }, text: '2500 米，撞 {railHit} 下，老周扣 {bill}——夜宵钱有了。' },
      { id: '2-13', trigger: 'split75', who: 'narrator', priority: 'high', text: '机台：3750 米，分段用时 {T75}。' },
      { id: '2-14', trigger: 'split75_prelude', who: 'lan', priority: 'high', cond: { attemptsMin: 1, lastVoidAtLt: 3750 }, text: '你上趟连上段都没跑完，还敢听这个？' },
      { id: '2-15A', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealClean', chainPos: 1, cond: { railHitEq: 0 }, text: '{lanCall}，没碰？我记你们的刹车点，是怕这山没人再来。' },
      { id: '2-15B', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealClean', chainPos: 2, text: '我就上过那行字一次：整晚只我一台车，机台没得挑，刻了 GREEN。' },
      { id: '2-15C', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealClean', chainPos: 3, text: '隔天就让人盖了。今晚别跑一半就没影……看弯心！' },
      { id: '2-16A', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealHit', chainPos: 1, cond: { railHitMin: 1 }, text: '{lanCall}，撞 {railHit} 下还敢来？我记你们的错，是怕这山没人再来。' },
      { id: '2-16B', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealHit', chainPos: 2, text: '我就上过那行字一次：整晚只我一台车，机台没得挑，刻了 GREEN。' },
      { id: '2-16C', trigger: 'split75', who: 'lan', priority: 'high', mustPlay: true, chainGroup: 'lanRevealHit', chainPos: 3, text: '隔天就让人盖了。今晚别跑一半就没影……看弯心！' },
      { id: '2-17', trigger: 'overtake', who: 'lan', priority: 'normal', targetAi: 2, passOrdinal: 1, text: '行啊，超我一回能吹到明天——下个弯我在后视镜里等你。' },
      { id: '2-18', trigger: 'overtaken', who: 'lan', priority: 'normal', targetAi: 2, passOrdinal: 1, text: '回去把刹车点背熟。' },
      { id: '2-19', trigger: 'rail', who: 'lan', priority: 'normal', railMin: 1, railMax: 5, mergeRail: true, text: '第 {railHit} 下！老周听见没，再撞两下直接滚下山。' },
      { id: '2-20', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 5, mergeRail: true, text: '第 {railHit} 笔，两百。' },
      { id: '2-21', trigger: 'nitroLock', who: 'lan', priority: 'normal', text: '气烧干了！三号位你是把氮气当鞭炮放吗？' },
      { id: '2-22', trigger: 'nitroLock', who: 'laozhou', priority: 'normal', text: '等一口气再点，别按着 Shift 不放。' },
      { id: '2-23', trigger: 'gate', who: 'lan', priority: 'high', atS: 4780, text: '前面沟渠弯，R17 右弯，收着点。别看我，我脸上有弯心啊？' },
      { id: '2-24', trigger: 'gate', who: 'laozhou', priority: 'normal', atS: 4780, text: '沟渠弯——过了就是终点直道。收油，别在最后一个弯丢人。' },
      { id: '2-25', trigger: 'final', who: 'narrator', priority: 'normal', afterS: 4860, contactSec: 0.6, noRailHit: true, text: '轮胎蹭上护栏，账本没响，秒表响了。' },
      { id: '2-26', trigger: 'finish', who: 'narrator', priority: 'high', text: '机台：终点。用时 {Tfin}，第 {pos} 名。' },
      { id: '2-27', trigger: 'finish', who: 'lan', priority: 'normal', text: '……下次别让我赢得这么无聊。' },
      { id: '2-28', trigger: 'finish', who: 'yinhu', priority: 'normal', cond: { yinPredOutcome: 'inputChanged' }, text: '输入变了。' },
      { id: '2-29', trigger: 'finish', who: 'yinhu', priority: 'normal', cond: { yinPredOutcome: 'withinTol' }, text: '误差在允许范围内。' },
      { id: '2-29B', trigger: 'finish', who: 'yinhu', priority: 'normal', cond: { yinPredOutcome: 'unfinished' }, text: '我还在路上。样本到站再补。' },
      { id: '2-30', trigger: 'finish', who: 'narrator', priority: 'normal', cond: { beatLan: false }, text: '岚在满员的夜里第一次压线成功。' }
    ]
  },

  // --------------------------------------------------------------------------
  // ch3 第三章「银狐」 0 → 5000 m · 雨 / 雾
  // --------------------------------------------------------------------------
  {
    id: 'ch3',
    order: 3,
    kicker: '第三章',
    title: '银狐',
    fullTitle: '第三章「银狐」',
    card: {
      tagline: '雨 / 雾——今夜第一趟从 A 段到 D 段都算数的下山。',
      cover: './assets/story/cover.jpg',
      lines: [
        '八台车沿上山路回到 0 米标准格。雨从发车前就下着，水汽吞掉了半条路。',
        '银狐在雨里开价：1250 米 26.0，2500 米 50.0，3750 米 68.1，终点 1:28.00。'
      ]
    },
    segment: {
      startS: 0,
      endS: 5000,
      startLabel: 'START · 0 M',
      endLabel: 'FINISH · 5000 M'
    },
    atmosphere: 'rain',
    atmosphereLabel: '雨 / 雾',
    goal: {
      type: 'yin_proved',
      label: '四道门全进，或当场拒绝后拿第 1',
      hint: '接受/假意接受：1250 m ≤ 26.0、2500 m ≤ 50.0、3750 m ≤ 68.1、终点 ≤ 1:28.00；当场拒绝：完赛第 1。',
      thresholds: { t25: 26.0, t50: 50.0, t75: 68.1, finish: 88.00 }
    },
    failRule: {
      railHitMax: 8,
      timeMax: 240,
      voidCard: '作废 · 这趟不算',
      timeoutNote: '超过 240 秒，雨夜窗口关闭',
      restartHint: '倒回山顶，等雨小一点，重来。这趟不算账。'
    },
    reveal: '数据缺口（按兑现分三层）：full（接受且四门全进 / 拒绝且拿第 1）→ 三格全空的完整表；partial（接受未全进）→ 只翻一行 1:12.68；none（拒绝未拿第 1）→ 平板不合上。老周雨里漏话；凯在沟渠弯留种子。',
    predYin: null,
    thresholdTol: null,
    thresholds: { t25: 26.0, t50: 50.0, t75: 68.1, finish: 88.00 },
    preRace: {
      id: '3-P',
      lines: [
        { who: 'narrator', text: '八台车沿上山路回到 0 米标准格。雨从发车前就下着，水汽吞掉了半条路。' },
        { who: 'narrator', text: '这是今夜第一趟从 A 段到 D 段都算数的下山。' },
        { who: 'yinhu', text: '三号位，我让不了你名次——这台车只归我开。' },
        { who: 'yinhu', text: '我能给你的是数。' },
        { who: 'yinhu', text: '1250 米 26.0，2500 米 50.0，3750 米 68.1。' },
        { who: 'yinhu', text: '终点 1:28.00。' },
        { who: 'yinhu', text: '四道门都进了，第 1 就是算出来的，不是捡来的。' },
        { who: 'lan', text: '他算的是路，你缺的是胆。' },
        { who: 'lan', text: '下雨也来？行，我陪你淋。别把护栏当扶手。' },
        { who: 'laozhou', text: '雨夜路滑。刹车点往后挪半米。', cond: { trust: '师承' } },
        { who: 'laozhou', text: '别追那台银车。他算的是你，不是你跑的路。', cond: { trust: '师承' } },
        { who: 'laozhou', text: '雨里别逞能。你欠的账我记着，车别撞散了。', cond: { trust: ['野路', '未定'] } },
        { who: 'narrator', text: '〔选择：A 接受 / B 假意接受 / C 当场拒绝〕', cond: { yinDeal: '未定' } }
      ],
      choice: {
        id: 'yin_deal',
        var: 'yin_deal',
        required: true,
        skipIfSet: true,
        options: [
          {
            id: 'A',
            label: '接受',
            value: '接受',
            playerLine: '行。四道门，我按你的数跑。',
            lines: [
              { who: 'yinhu', text: '成交。四道门，按分段算。' },
              { who: 'yinhu', text: '模型成立，对你有好处。' },
              { who: 'narrator', text: '老周没拦，也没劝。频道里只剩雨声。' },
              { who: 'lan', text: '行啊，还真敢接。别到时候少一秒都哭。' }
            ]
          },
          {
            id: 'B',
            label: '假意接受',
            value: '假意接受',
            playerLine: '行，我听着。',
            lines: [
              { who: 'yinhu', text: '模型不管你信不信，只认分段。' },
              { who: 'narrator', text: '他低头在表上勾了一笔。' },
              { who: 'laozhou', text: '……' },
              { who: 'narrator', text: '老周沉默得比平时更久。' },
              { who: 'lan', text: '跟算盘的演戏？行，我买票看。' }
            ]
          },
          {
            id: 'C',
            label: '当场拒绝',
            value: '当场拒绝',
            playerLine: '我不按别人的数跑。',
            lines: [
              { who: 'yinhu', text: '行。拒绝也是一种输入。' },
              { who: 'narrator', text: '频道里只剩雨声。银狐下线了。' },
              { who: 'lan', text: '有胆。就是不知道够不够。' },
              { who: 'laozhou', text: '不接他的数，就跑你自己的路。' },
              { who: 'laozhou', text: '雨大。看路。' }
            ]
          }
        ]
      },
      afterChoice: [],
      optional: [
        {
          id: 'side_silver_car',
          label: '看一眼那台银车',
          kind: 'side',
          lines: [
            { who: 'narrator', text: '银灰、无尾翼、四圆尾灯、中置双出；你动他也动，像有人从发车格起就在记你的走线。' }
          ]
        }
      ]
    },
    postRace: {
      win: {
        id: '3-W',
        lines: [
          // 3-W1 B 段（接受/假意接受，四门全进）与 3-W2 B 段（当场拒绝且 pos===1）
          { who: 'yinhu', text: '模型成立。', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'narrator', text: '他翻开平板，把完整表转向你。', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'narrator', text: '他盯着成绩看了两秒，把平板翻了过来。', cond: { yinDeal: ['当场拒绝', '未定'] } },
          { who: 'narrator', text: '他翻开平板，把完整表转向你。', cond: { yinDeal: ['当场拒绝', '未定'] } },
          // 3-X-FULL 完整翻表（两条 yin_proved=true 路径共用）
          { who: 'narrator', text: '平板上的表停在最后一行：1:12.68。' },
          { who: 'narrator', text: '1250、2500、3750 三格全空。' },
          { who: 'player', text: '这三格怎么是空的？' },
          { who: 'yinhu', text: '下班以后我删的。' },
          { who: 'yinhu', text: '每一段都比模型快，总误差超了阈值。' },
          { who: 'yinhu', text: '留着它，模型就是废纸。我也什么都不是。' },
          { who: 'player', text: '所以你把它们删了？' },
          { who: 'yinhu', text: '不是造假。是清洗。' },
          { who: 'yinhu', text: '名字，从来没有人刻上过。' },
          { who: 'yinhu', text: '你要的那句话我说完了：去问肯开口的人。' },
          { who: 'narrator', text: '他没道歉，也没说要恢复。表上只剩一次数据缺口。' },
          { who: 'narrator', text: '雨里，老周合上账本。交钥匙的事，他整段没提。' }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_rerun',
            label: '你为什么一趟趟开着自己的车重跑？',
            kind: 'ask',
            lines: [
              { who: 'player', text: '你为什么一趟趟开着自己的车重跑？' },
              { who: 'yinhu', text: '验证模型。' },
              { who: 'narrator', text: '他合上平板，没再解释。' }
            ]
          },
          {
            id: 'ask_who_speaks',
            label: '肯开口的人是谁？',
            kind: 'ask',
            lines: [
              { who: 'player', text: '肯开口的人是谁？' },
              { who: 'yinhu', text: '山上最不肯开口的那一个。' },
              { who: 'narrator', text: '他把目光移回计时表，不再说了。' }
            ]
          }
        ]
      },
      lose: {
        id: '3-L',
        lines: [
          // 3-L1 B 段（接受/假意接受，未全进 → partial）
          { who: 'narrator', text: '他翻开平板，只停在一行——1:12.68，没有分段格。然后他把平板合上。', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'yinhu', text: '交易没兑现。模型只给你看结果，不给你看底。', cond: { yinDeal: ['接受', '假意接受'] } },
          // 3-L2 B 段（当场拒绝且 pos!==1 → none）
          { who: 'narrator', text: '他连平板都没翻开。', cond: { yinDeal: ['当场拒绝', '未定'] } },
          { who: 'yinhu', text: '拒绝是样本，不是客户。表不给你看。', cond: { yinDeal: ['当场拒绝', '未定'] } },
          // 3-X-PARTIAL 只翻一行
          { who: 'narrator', text: '平板上只亮着一行：1:12.68。下面的分段格被折在下一屏里，没翻出来。', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'player', text: '后面呢？', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'yinhu', text: '交易没兑现，不回答假设。', cond: { yinDeal: ['接受', '假意接受'] } },
          { who: 'narrator', text: '他把平板合上。雨里，老周合上账本；交钥匙的事，他整段没提。', cond: { yinDeal: ['接受', '假意接受'] } },
          // 3-X-NONE 合上平板
          { who: 'narrator', text: '银狐收起平板，没有翻开。雨里只剩雨声。', cond: { yinDeal: ['当场拒绝', '未定'] } },
          { who: 'narrator', text: '老周合上账本；交钥匙的事，他整段没提。', cond: { yinDeal: ['当场拒绝', '未定'] } }
        ],
        choice: null,
        afterChoice: [],
        optional: [
          {
            id: 'ask_blank_below',
            label: '那一行下面为什么空着？',
            kind: 'ask',
            cond: { yinDeal: ['接受', '假意接受'] },
            lines: [
              { who: 'player', text: '那一行下面为什么空着？' },
              { who: 'yinhu', text: '交易没兑现。等你先把四道门跑进来，再问。' },
              { who: 'narrator', text: '他把平板塞回风衣内侧，没再解释。' }
            ]
          }
        ]
      },
      void: {
        id: '3-Void',
        lines: [
          { who: 'narrator', text: '雨声突然压低。停表声落下。' },
          { who: 'laozhou', text: '雨把护栏下湿了。车再撞就不成样子。' },
          { who: 'laozhou', text: '倒回山顶，等雨小一点，重来。这趟不算账。' },
          { who: 'narrator', text: '机台重新亮灯。雨还在下。' },
          { who: 'yinhu', text: '样本作废，重采。' },
          { who: 'lan', text: '雨夜重跑？行，我陪你淋着。' },
          { who: 'laozhou', text: '雨路滑。刹车点往后挪半米。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      coda: null
    },
    silence: null,
    radios: [
      { id: '3-01', trigger: 'start', who: 'yinhu', priority: 'normal', minTime: 1.8, cond: { yinDeal: ['当场拒绝', '未定'] }, text: '那你就跑给我看。' },
      { id: '3-02', trigger: 'start', who: 'yinhu', priority: 'normal', minTime: 1.8, cond: { yinDeal: ['接受', '假意接受'] }, text: '计时开始。四道门，按表跑。' },
      { id: '3-03', trigger: 'split25', who: 'narrator', priority: 'high', text: '机台：1250 米，{T25}。' },
      { id: '3-04', trigger: 'split25', who: 'yinhu', priority: 'normal', cond: { yinDeal: ['接受', '假意接受'] }, text: '1250：目标 26.0，实际 {T25}，差 {d25} 秒。' },
      { id: '3-05', trigger: 'split50', who: 'narrator', priority: 'high', text: '机台：2500 米，{T50}。' },
      { id: '3-06', trigger: 'split50', who: 'yinhu', priority: 'normal', cond: { yinDeal: ['接受', '假意接受'] }, text: '2500：目标 50.0，实际 {T50}，差 {d50} 秒。' },
      { id: '3-07', trigger: 'split75', who: 'narrator', priority: 'high', text: '机台：3750 米，{T75}。' },
      { id: '3-08', trigger: 'split75', who: 'yinhu', priority: 'normal', cond: { yinDeal: ['接受', '假意接受'], splitsGatesOk: true }, text: '3750：目标 68.1，实际 {T75}，差 {d75}。三门全进。' },
      { id: '3-09', trigger: 'split75', who: 'yinhu', priority: 'normal', cond: { yinDeal: ['接受', '假意接受'], splitsGatesOk: false }, text: '3750：目标 68.1，实际 {T75}。有门没过，照表跑。' },
      { id: '3-10', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealMaster', chainPos: 1, afterS: 3800, fallbackS: 4400, gap: [{ ai: 3, mode: 'abs', op: '<=', m: 18 }, { ai: 3, mode: 'playerAhead', op: '>=', m: 20 }], cond: { trust: '师承' }, text: '报数：{laozhouCall}……山脚见。' },
      { id: '3-11', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealMaster', chainPos: 2, text: '……我送过一个人下山。车回来了，他没回来。' },
      { id: '3-12', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealMaster', chainPos: 3, text: '前面第三个弯外侧有砂。' },
      { id: '3-13', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealRoad', chainPos: 1, afterS: 3800, fallbackS: 4400, gap: [{ ai: 3, mode: 'abs', op: '<=', m: 18 }, { ai: 3, mode: 'playerAhead', op: '>=', m: 20 }], cond: { trust: ['野路', '未定'] }, text: '……{laozhouCall}，报数。' },
      { id: '3-14', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealRoad', chainPos: 2, text: '……我送过一个人下山。车回来了，他没回来。' },
      { id: '3-15', trigger: 'gate', who: 'laozhou', priority: 'high', mustPlay: true, chainGroup: 'zhouRevealRoad', chainPos: 3, text: '前面第三个弯外侧有砂。' },
      { id: '3-16', trigger: 'overtake', who: 'yinhu', priority: 'normal', targetAi: 3, passOrdinal: 1, text: '你超了我一次。样本里记一笔。' },
      { id: '3-17', trigger: 'gate', who: 'yinhu', priority: 'normal', afterS: 4000, gap: { ai: 3, mode: 'abs', op: '<', m: 15 }, text: '误差在收窄。继续。' },
      { id: '3-18', trigger: 'rail', who: 'lan', priority: 'normal', railMin: 1, railMax: 7, mergeRail: true, text: '{lanCall}，第 {railHit} 下！……雨大，慢点也行，别不来啊。' },
      { id: '3-19', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 7, mergeRail: true, text: '第 {railHit} 笔，两百。' },
      { id: '3-20', trigger: 'nitroLock', who: 'lan', priority: 'normal', text: '气烧干了！{lanCall}，你把氮气当鞭炮放吗？' },
      { id: '3-21', trigger: 'gate', who: 'kai', priority: 'normal', afterS: 4800, gap: { ai: 0, mode: 'abs', op: '<=', m: 10 }, text: '沟渠弯外侧的护栏不吃账，只吃时间。' },
      { id: '3-22', trigger: 'final', who: 'narrator', priority: 'normal', afterS: 4860, contactSec: 0.6, noRailHit: true, text: '蹭上了，没进账——秒表记着。' },
      { id: '3-23', trigger: 'finish', who: 'narrator', priority: 'high', text: '机台：终点。用时 {Tfin}，第 {pos} 名。' },
      { id: '3-24', trigger: 'finish', who: 'yinhu', priority: 'high', cond: { yinDeal: ['接受', '假意接受'], yinProved: true }, text: '1:28.00，差 {dfin} 秒。四门全进，命中。' },
      { id: '3-25', trigger: 'finish', who: 'yinhu', priority: 'high', cond: { yinDeal: ['接受', '假意接受'], yinProved: false }, text: '目标 1:28.00，差 {dfin}。秒数来自输入，不来自数。' },
      { id: '3-26', trigger: 'finish', who: 'yinhu', priority: 'high', cond: { yinDeal: ['当场拒绝', '未定'], pos: 1 }, text: '……未授权的样本。你没按我的数跑，跑进了我的数。' },
      { id: '3-27', trigger: 'finish', who: 'yinhu', priority: 'high', cond: { yinDeal: ['当场拒绝', '未定'], posNot: 1 }, text: '你没进区间，也没进那道门。拒绝是你的事，结果在表里。' },
      { id: '3-28', trigger: 'finish', who: 'lan', priority: 'low', trailing: true, text: '雨停了再走。' }
    ]
  },

  // --------------------------------------------------------------------------
  // ch4 终章「山神」 0 → 5000 m · 残夜将尽 / 薄雾
  // --------------------------------------------------------------------------
  {
    id: 'ch4',
    order: 4,
    kicker: '终章',
    title: '山神',
    fullTitle: '终章「山神」',
    card: {
      tagline: '残夜将尽 · 薄雾——最后一趟，山脚计时碑在雾里只看得见轮廓。',
      cover: './assets/story/cover.jpg',
      lines: [
        '八台车沿上山路回到 0 米标准格。薄雾，最后一层天光正往山脊那头抬起。',
        '末排的紫车亮着灯，照例让所有人先走。',
        '山脚计时碑的最后一行只浅刻着 1:12.68，名字位空着。'
      ]
    },
    segment: {
      startS: 0,
      endS: 5000,
      startLabel: 'START · 0 M',
      endLabel: 'FINISH · 5000 M'
    },
    atmosphere: 'dawn-mist',
    atmosphereLabel: '残夜将尽 · 薄雾（黎明前）',
    goal: {
      type: 'champion',
      label: '终章第 1 名',
      hint: '冲线时压过全部 7 台 AI。第 1 名才开放写自己或留白；本趟问出口则无论名次只开放代刻。',
      thresholds: null
    },
    failRule: {
      railHitMax: 10,
      timeMax: 240,
      voidCard: '作废 · 这趟不算',
      timeoutNote: '超过 240 秒，山门要关了',
      restartHint: '倒回山顶。最后一趟，重跑。'
    },
    reveal: '一次落笔：那一夜的名字（仅问时/碑前问名）、凯的 1:12.69（赛中沟渠弯）、隼的刻刀、碑面「账未清」与钥匙归属、四种结局。',
    predYin: null,
    thresholdTol: null,
    thresholds: null,
    preRace: {
      id: '4-P',
      lines: [
        { who: 'narrator', text: '八台车沿上山路回到 0 米标准格。薄雾，最后一层天光正往山脊那头抬起。' },
        { who: 'narrator', text: '末排的紫车亮着灯，照例让所有人先走。' },
        { who: 'narrator', text: '台灯下，老周对着无线电，拿出那块停在 1:12.68 的旧码表。' },
        { who: 'laozhou', text: '你今晚一句都没问过。好，那我也不绕弯。要不要知道这台车原来是谁的？', cond: { asksEq: 0 } },
        { who: 'laozhou', text: '你问过 {asks} 次了。……这回我替你问：要不要知道这台车原来是谁的？', cond: { asksMin: 1 } },
        { who: 'narrator', text: '〔选择：A 问 / B 不问〕' }
      ],
      choice: {
        id: 'name_asked',
        var: 'ask.name_asked',
        required: true,
        options: [
          {
            id: 'A',
            label: '问',
            value: true,
            playerLine: '我想知道。',
            lines: [],
            confirm: {
              warnSpeaker: 'laozhou',
              warnText: '问出口，账就记在你头上：你得替他把这一行填上。想好了再问——我不拦你。',
              yesId: 'A-YES',
              yesLabel: '还是问',
              yesValue: true,
              yesLines: [
                { who: 'player', text: '还是问。' },
                { who: 'laozhou', text: '阿屿。' },
                { who: 'narrator', text: '他说出这个名字，像卸下一块压了多年的零件。' },
                { who: 'laozhou', text: '车是他的，路是你的。' },
                { who: 'laozhou', text: '那一夜我递的钥匙、我送他下山，也是我按停那块表。' },
                { who: 'laozhou', text: '天亮前我在旧库找到的是车，不是一个人。' },
                { who: 'laozhou', text: '那三条条款，是我给那一夜补的作业。不是押你，是押我自己。' },
                { who: 'narrator', text: '码表上的 1:12.68，这一次有了名字。' }
              ],
              noId: 'A-NO',
              noLabel: '算了，不问',
              noValue: false,
              noLines: [
                { who: 'player', text: '……算了。不问。' },
                { who: 'narrator', text: '老周沉默了很久，把码表收回口袋。' },
                { who: 'laozhou', text: '……那这台车就是你的了。' },
                { who: 'laozhou', text: '走吧，别让我再等一趟。' },
                { who: 'laozhou', text: '账是账，路是路。今晚不再提条款。' }
              ]
            }
          },
          {
            id: 'B',
            label: '不问',
            value: false,
            playerLine: '……算了。不问。',
            lines: [
              { who: 'narrator', text: '老周沉默了很久，把码表收回口袋。' },
              { who: 'laozhou', text: '……那这台车就是你的了。' },
              { who: 'laozhou', text: '走吧，别让我再等一趟。' },
              { who: 'laozhou', text: '账是账，路是路。今晚不再提条款。' }
            ]
          }
        ]
      },
      // 4-KaiTail / 4-Echo / 4-N：choice 解析后继续播的公共台词（不复制进各 Option）
      afterChoice: [
        // 4-KaiTail：k_face × beat_kai 八种赛前赠言尾巴
        { who: 'kai', text: '你替人送车，却比我先到 2500 米。', cond: { kFace: '坦白', beatKai: true } },
        { who: 'kai', text: '今晚你替谁开都行，把它开到山脚。', cond: { kFace: '坦白', beatKai: true } },
        { who: 'kai', text: '车是别人的，脚是你的。', cond: { kFace: '坦白', beatKai: false } },
        { who: 'kai', text: '上次你只做到一半——今晚别替别人省那半拍。', cond: { kFace: '坦白', beatKai: false } },
        { who: 'kai', text: '你说车在我手里就是替你开。', cond: { kFace: '嘴硬', beatKai: true } },
        { who: 'kai', text: '那这 0.01 秒，你差得起吗。', cond: { kFace: '嘴硬', beatKai: true } },
        { who: 'kai', text: '三号位，你说替自己开。2500 米我没看见。', cond: { kFace: '嘴硬', beatKai: false } },
        { who: 'kai', text: '今晚先让我看见。', cond: { kFace: '嘴硬', beatKai: false } },
        { who: 'kai', text: '你问我替谁开——我替那行字开了几年。', cond: { kFace: '反问', beatKai: true } },
        { who: 'kai', text: '今晚换你抬头看它。', cond: { kFace: '反问', beatKai: true } },
        { who: 'kai', text: '你问我替谁开，又没追上我。', cond: { kFace: '反问', beatKai: false } },
        { who: 'kai', text: '今晚先追上，再问。', cond: { kFace: '反问', beatKai: false } },
        { who: 'kai', text: '2500 米你比我先到，可你还没答我。', cond: { kFace: ['未答', '未定'], beatKai: true } },
        { who: 'kai', text: '今晚到山脚之前，把答案跑出来。', cond: { kFace: ['未答', '未定'], beatKai: true } },
        { who: 'kai', text: '你还没答我替谁开，也没追上我。', cond: { kFace: ['未答', '未定'], beatKai: false } },
        { who: 'kai', text: '今晚一起答。', cond: { kFace: ['未答', '未定'], beatKai: false } },
        // 4-Echo：岚 lan_reply × beat_lan 八种回响
        { who: 'lan', text: '嘴硬的人来最晚一趟；今晚八台车齐了，谁都不许早退。', cond: { lanReply: '回怼', beatLan: true } },
        { who: 'lan', text: '上趟输了还嘴硬？行，八台车齐了，今晚谁都不许早退。', cond: { lanReply: '回怼', beatLan: false } },
        { who: 'lan', text: '装聋的，上趟算你狠——今晚我大点声，八台车都齐了。', cond: { lanReply: '装聋', beatLan: true } },
        { who: 'lan', text: '还装聋？上趟输了还装。今晚我大点声，谁都不许早退。', cond: { lanReply: '装聋', beatLan: false } },
        { who: 'lan', text: '接梗的人来得倒齐。今晚八台车都在，谁都不许早退。', cond: { lanReply: '接梗', beatLan: true } },
        { who: 'lan', text: '上趟好不容易赢你一回，今晚别以为还有这种好事。', cond: { lanReply: '接梗', beatLan: false } },
        { who: 'lan', text: '上趟连话都没接，还跑得挺快。今晚八台车齐了，谁都不许早退。', cond: { lanReply: ['未答', '未定'], beatLan: true } },
        { who: 'lan', text: '上趟连话都不接，还输给我。今晚八台车齐了，不许装死。', cond: { lanReply: ['未答', '未定'], beatLan: false } },
        // 4-Echo：银狐 yin_deal × yin_proved 四种回响
        { who: 'yinhu', text: '四道门全进了，模型成立。', cond: { yinDeal: ['接受', '假意接受'], yinProved: true } },
        { who: 'yinhu', text: '差的秒数来自输入，不来自数。', cond: { yinDeal: ['接受', '假意接受'], yinProved: false } },
        { who: 'yinhu', text: '你没按我的数跑，却跑进了我的数。', cond: { yinDeal: ['当场拒绝', '未定'], yinProved: true } },
        { who: 'yinhu', text: '拒绝也是一种变量，结果在区间内。', cond: { yinDeal: ['当场拒绝', '未定'], yinProved: false } },
        // 4-N：老周松口与隼
        { who: 'laozhou', text: '隼让你先走，不是因为慢。' },
        { who: 'laozhou', text: '今晚那罐气你踩就是了。' },
        { who: 'narrator', text: '末排的紫车在雾里闪了一下灯。' },
        { who: 'sun', text: '我不说他的名字，说了就得替他守。', cond: { nameAsked: false } },
        { who: 'sun', text: '问出来了。账在你头上——看你的手。', cond: { nameAsked: true } }
      ],
      optional: []
    },
    postRace: {
      // 4-W1 B 段前两行（结算批播完后进入）；第三行〔落笔模块开启…〕按 contract 不写入（postRace.win 仅含两行）
      win: {
        id: '4-W',
        lines: [
          { who: 'narrator', text: '雾里，计时碑的最后一行亮在灯下。' },
          { who: 'narrator', text: '1:12.68。名字位空着。' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      // 结局 D 的 DOM 追加在 ENDINGS.D.lines（contract §2.6/§4.3.1），此处固定为 null
      lose: null,
      void: {
        id: '4-Void',
        lines: [
          { who: 'narrator', text: '雾里一声很轻的风。无线电全静，停表声随后落下。' },
          { who: 'laozhou', text: '车撞成这样，山不会让你碰那支笔。' },
          { who: 'laozhou', text: '倒回山顶。最后一趟，重跑。' },
          { who: 'narrator', text: '机台重新亮灯。雾没散。' },
          { who: 'laozhou', text: '重来也算数。看路。' },
          { who: 'narrator', text: '〔发车 1.8 s 后由隼按 4-02 说「山只认最快的手。」，此处不重复。〕' },
          { who: 'narrator', text: '〔系统注：name_asked 已清回 null，新一趟赛前重新问名；账本保留；凯揭底若上一趟未在沟渠弯触发，本趟可再次触发。〕' }
        ],
        choice: null,
        afterChoice: [],
        optional: []
      },
      coda: null
    },
    // 4-R 最后 100 m 强制静默：roadLen ≥ 4900 且 state.pos === 1 首次同时成立；非无线电旁白卡
    silence: {
      atS: 4900,
      cond: { pos: 1 },
      lines: [
        '第一位进入最后一百米。',
        '无线电全员静默。只剩引擎和雾。'
      ],
      duration: 2.5
    },
    radios: [
      { id: '4-01', trigger: 'start', who: 'laozhou', priority: 'normal', minTime: 1.8, cond: { attemptsEq: 0 }, text: '走了。把车带到山脚，别的到站再说。' },
      { id: '4-02', trigger: 'start', who: 'sun', priority: 'normal', minTime: 1.8, cond: { attemptsMin: 1 }, text: '山只认最快的手。' },
      { id: '4-03', trigger: 'split25', who: 'narrator', priority: 'high', text: '机台：1250 米，{T25}，第 {pos} 位。' },
      { id: '4-04', trigger: 'split50', who: 'narrator', priority: 'high', text: '机台：2500 米，{T50}，第 {pos} 位。' },
      { id: '4-05', trigger: 'split75', who: 'narrator', priority: 'high', text: '机台：3750 米，{T75}，第 {pos} 位。' },
      { id: '4-06', trigger: 'overtake', who: 'sun', priority: 'normal', targetAi: 5, passOrdinal: 1, cond: { railCleanSoFar: true }, text: '手上没账。过去。' },
      { id: '4-07', trigger: 'overtake', who: 'sun', priority: 'normal', targetAi: 5, passOrdinal: 1, cond: { railCleanSoFar: false }, text: '护栏的账，山记着。过去。' },
      { id: '4-08', trigger: 'overtake', who: 'sun', priority: 'low', targetAi: 5, passOrdinal: 2, text: '牌在格就在。山只认最快的手——旧牌不替你跑一米。' },
      { id: '4-09', trigger: 'overtaken', who: 'sun', priority: 'normal', targetAi: 5, passOrdinal: 1, text: '你是来跑山的，还是来问路的。' },
      { id: '4-10', trigger: 'place', who: 'sun', priority: 'normal', placePos: 1, gap: { ai: 5, mode: 'aiBehind', min: 0, op: '<', m: 8 }, text: '第一是借来的。到山脚才算。' },
      { id: '4-11', trigger: 'overtake', who: 'kai', priority: 'normal', targetAi: 0, passOrdinal: 1, text: '……沟渠弯见。' },
      { id: '4-12', trigger: 'overtaken', who: 'kai', priority: 'normal', targetAi: 0, passOrdinal: 1, text: '别盯我的尾灯。盯你的刹车点。' },
      { id: '4-13', trigger: 'overtake', who: 'lan', priority: 'normal', targetAi: 2, passOrdinal: 1, text: '喂，刚那下不算！' },
      { id: '4-14', trigger: 'overtaken', who: 'lan', priority: 'normal', targetAi: 2, passOrdinal: 1, text: '{lanCall}，你后视镜里是我。' },
      { id: '4-15', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 9, belowS: 4860, mergeRail: true, text: '第 {railHit} 笔，两百。' },
      { id: '4-16', trigger: 'rail', who: 'laozhou', priority: 'normal', railMin: 1, railMax: 9, atOrAboveS: 4860, mergeRail: true, text: '最后一笔，两百。到山脚再算。' },
      { id: '4-17', trigger: 'final', who: 'narrator', priority: 'normal', afterS: 4860, contactSec: 0.6, noRailHit: true, onceKey: 'gutterNarr', text: '蹭上了，账本不记，时间记。' },
      { id: '4-17K1', trigger: 'gate', who: 'kai', priority: 'high', mustPlay: true, chainGroup: 'kaiReveal', chainPos: 1, onceKey: 'kaiReveal', afterS: 4800, gap: { ai: 0, mode: 'abs', op: '<=', m: 12 }, text: '1:12.69。我跑的。差 0.01 秒。' },
      { id: '4-17K1c', trigger: 'final', who: 'kai', priority: 'high', mustPlay: true, chainGroup: 'kaiReveal', chainPos: 1, onceKey: 'kaiReveal', afterS: 4860, contactSec: 0.4, noRailHit: true, text: '1:12.69。我跑的。差 0.01 秒。' },
      { id: '4-17K2', trigger: 'gate', who: 'kai', priority: 'high', mustPlay: true, chainGroup: 'kaiReveal', chainPos: 2, text: '出沟渠弯那一下蹭了护栏，没进账——我账面零擦护栏。' },
      { id: '4-17K3', trigger: 'gate', who: 'kai', priority: 'high', mustPlay: true, chainGroup: 'kaiReveal', chainPos: 3, text: '不是我不敢犯错；是我不敢再像那晚那样开。' },
      { id: '4-18', trigger: 'finish', who: 'narrator', priority: 'high', text: '机台：终点。用时 {Tfin}，第 {pos} 名。' },
      { id: '4-18K', trigger: 'finish', who: 'kai', priority: 'high', cond: { kaiReveal: false }, text: '1:12.69。我跑的。差 0.01 秒——出沟渠弯蹭了护栏，没进账。' },
      { id: '4-19', trigger: 'finish', who: 'sun', priority: 'high', cond: { posNot: 1 }, text: '山只认最快的手。' },
      { id: '4-20', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { posNot: 1, nameAsked: false }, text: '没拿第一，笔不归你。账本上的数我留着。钥匙我先收着。' },
      { id: '4-21', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { posNot: 1, nameAsked: true }, text: '没拿第一，账照记，字照刻。……你问出口了。' },
      { id: '4-22', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { pos: 1, nameAsked: false, ledgerClean: true }, text: '手上干净。笔在那儿——怎么落，你自己定。' },
      { id: '4-23', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { pos: 1, nameAsked: false, ledgerDirty: true }, text: '账是账，路是路。笔在那儿——怎么落，你自己定。' },
      { id: '4-22T', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { pos: 1, nameAsked: true, ledgerClean: true }, text: '手上干净。名字是你问出来的——替他填上。' },
      { id: '4-23T', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { pos: 1, nameAsked: true, ledgerDirty: true }, text: '账是账，路是路。名字是你问出来的——替他填上。' },
      { id: '4-22S', trigger: 'finish', who: 'laozhou', priority: 'high', cond: { scrapesMin: 1 }, text: '墙上蹭过 {scrapes} 下，表上记着。' }
    ]
  }
];
// ============================================================================
// ENDINGS：结局 A/B/C/D（contract §2.6）
// ENDINGS.A/B/C.lines = 落笔提交后播放的结局段（§8.5 4-EA-F / 4-EB / 4-EC / 4-W2 落笔后段），
//   含 name_asked=true/false、pos=1/≠1、账未清、完整送到、trust、银狐 yinReveal 条件行；
//   4-EA-F 的「老周：他的名字，叫阿屿。」仅 cond { nameAsked: false } 出现；
//   不含落笔前的结算批与 4-W1/W2/D 的 B 段引导句（雾里两句已在 CHAPTERS[4].postRace.win）。
// ENDINGS.D.lines = 4-D 的 DOM 追加全文（§8.5:2289-2297）。
// ============================================================================
export const ENDINGS = {
  A: {
    id: 'A',
    title: '代刻 · 守这一行',
    tag: '结局 A',
    aliasInput: false,
    signTemplate: '代刻：三号位 · 终章第 {N} 名',
    lines: [
      { who: 'narrator', text: 'A 按钮上没有名字。你按下它，机台再问一遍：不能反悔。', cond: { nameAsked: false } },
      { who: 'narrator', text: '落笔模块只亮着 A。B、C 置灰，底部小字：「名字是从你嘴里问出来的，账记在你头上：你得替他把这一行填上」。', cond: { nameAsked: true } },
      { who: 'player', text: '替他落款。' },
      { who: 'laozhou', text: '他的名字，叫阿屿。', cond: { nameAsked: false } },
      { who: 'narrator', text: '老周在碑前说出这个名字，当场记下一笔。', cond: { nameAsked: false } },
      { who: 'narrator', text: '你提笔，在空位补上：阿屿。', cond: { nameAsked: false } },
      { who: 'narrator', text: '你在空位补上：阿屿。', cond: { nameAsked: true } },
      { who: 'narrator', text: '落款：代刻：三号位 · 终章第 {N} 名。' },
      { who: 'narrator', text: '落款下另加刻一行小字：账未清：{ledgerClause}。', cond: { ledgerDirty: true } },
      { who: 'sun', text: '山认最快的手，也认账。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '隼走过来，黑手套抹过那行浅刻。' },
      { who: 'narrator', text: '手套虎口的磨损，与刻痕对得上。' },
      { who: 'sun', text: '浅的是我刻的。' },
      { who: 'sun', text: '刻了这么多年，今天才算刻完。' },
      { who: 'narrator', text: '他往旁边让了半步。山脚碑前，多了一个守行人。' },
      { who: 'laozhou', text: '手上干净。……这一行，交给你守。', cond: { ledgerClean: true } },
      { who: 'laozhou', text: '账是账，路是路。你欠的账我记着，这一行你替他守着。这行字，是你自己撞出来的。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '老周站在碑旁，不替你选，也不走开。', cond: { pos: 1 } },
      { who: 'narrator', text: '老周站在碑旁，没再说什么。账本上那一页，他替你合上了。', cond: { nameAsked: true, posNot: 1 } },
      { who: 'narrator', text: '老周把红车钥匙放进你手心。', cond: { fullDelivered: true } },
      { who: 'laozhou', text: '车是阿屿的，路是你的。钥匙拿好。', cond: { fullDelivered: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上，他没再拿走。', cond: { nameAsked: false, trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上，老周没有递。', cond: { nameAsked: false, ledgerDirty: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上，老周不递。', cond: [{ nameAsked: true, ledgerDirty: true }, { nameAsked: true, trust: ['野路', '未定'], ledgerClean: true }] },
      { who: 'laozhou', text: '要开，自己回来拿。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'laozhou', text: '账没清，钥匙先搁这儿。你什么时候来拿，自己定。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '〔结局 A · 代刻 · 守这一行〕', cond: { nameAsked: false } },
      { who: 'narrator', text: '〔结局 A · 代刻 · 带终章第 {N} 名〕', cond: { nameAsked: true } },
      { who: 'narrator', text: '我把名字押在一行浅刻旁边。', cond: { pos: 1 } },
      { who: 'narrator', text: '我没跑第一，可这一行是我问出口、亲手填上的。', cond: { posNot: 1 } },
      { who: 'narrator', text: '从今晚起，山脚多一个守夜的人，少一个只想着下山的人。' }
    ]
  },
  B: {
    id: 'B',
    title: '落款 · 今夜最快',
    tag: '结局 B',
    aliasInput: true,
    aliasMin: 2,
    aliasMax: 6,
    aliasError: '代号 2–6 个字',
    line2Template: '{代号}　{Tfin} · 今夜最快',
    hiddenBreakLine: '打破 1:12.68 · 碑上最快',
    breakTime: 72.68,
    lines: [
      { who: 'narrator', text: '你在最后一行下面另起一行。' },
      { who: 'player', text: '写上我自己。代号：{代号}。' },
      { who: 'narrator', text: '碑面多了一行：{代号}　{Tfin} · 今夜最快。' },
      { who: 'narrator', text: '下方另加刻：账未清：{ledgerClause}。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '下方另加刻：打破 1:12.68 · 碑上最快。', cond: { finishTimeLt: 72.68 } },
      { who: 'narrator', text: '1:12.68 那一行，仍浅刻，仍空着。' },
      { who: 'sun', text: '山只认最快的手。' },
      { who: 'sun', text: '山认最快的手，也认账。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '他看了一眼，转身走了。' },
      { who: 'yinhu', text: '……记一笔。这一行不删。', cond: { yinReveal: 'full' } },
      { who: 'yinhu', text: '……记一笔。', cond: { yinReveal: ['partial', 'none'] } },
      { who: 'laozhou', text: '手上干净，工钱照给。车是原来那位的，名字是你的。', cond: { trust: '师承', ledgerClean: true } },
      { who: 'laozhou', text: '手上干净，工钱照给。名字是你的了。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'laozhou', text: '账是账，路是路。你写的是你自己的名字。车是原来那位的，名字是你的。这行字，是你自己撞出来的。', cond: { trust: '师承', ledgerDirty: true } },
      { who: 'laozhou', text: '账是账，路是路。你写的是你自己的名字。名字是你的了。这行字，是你自己撞出来的。', cond: { trust: ['野路', '未定'], ledgerDirty: true } },
      { who: 'narrator', text: '老周把钥匙放进你手心。', cond: { fullDelivered: true } },
      { who: 'laozhou', text: '钥匙拿好。', cond: { fullDelivered: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'laozhou', text: '要开，自己回来拿。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上，老周不递。', cond: { ledgerDirty: true } },
      { who: 'laozhou', text: '账没清，钥匙先搁这儿。你什么时候来拿，自己定。', cond: { ledgerDirty: true } },
      { who: 'lan', text: '今晚人齐了。' },
      { who: 'narrator', text: '〔结局 B · 落款 · 今夜最快〕' },
      { who: 'narrator', text: '我把自己写在一行时间下面——山会记住我。' },
      { who: 'narrator', text: '直到下一夜有人跑得更快；而那一行空着，还是空的。' }
    ]
  },
  C: {
    id: 'C',
    title: '留白 · 等下一个',
    tag: '结局 C',
    lines: [
      { who: 'narrator', text: '你握了笔，又放回原处。' },
      { who: 'narrator', text: '空行保持原样：1:12.68　〔　　〕。' },
      { who: 'sun', text: '那就等下一个。' },
      { who: 'narrator', text: '他转身。认了这个选择，也没拦你。' },
      { who: 'laozhou', text: '你看过了，没问，也没写。行。' },
      { who: 'narrator', text: '他把码表收起来。表停在 1:12.68。' },
      { who: 'laozhou', text: '手上干净。', cond: { ledgerClean: true } },
      { who: 'laozhou', text: '账是账，路是路。', cond: { ledgerDirty: true } },
      { who: 'narrator', text: '老周把钥匙放进你手心。', cond: { fullDelivered: true } },
      { who: 'laozhou', text: '钥匙拿好。路自己记着。', cond: { fullDelivered: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'laozhou', text: '要开，自己回来拿。', cond: { trust: ['野路', '未定'], ledgerClean: true } },
      { who: 'narrator', text: '钥匙压在碑前石沿上，老周不递。', cond: { ledgerDirty: true } },
      { who: 'laozhou', text: '账没清，钥匙先搁这儿。你什么时候来拿，自己定。', cond: { ledgerDirty: true } },
      { who: 'lan', text: '山脚灯还亮着。' },
      { who: 'narrator', text: '〔结局 C · 留白 · 等下一个〕' },
      { who: 'narrator', text: '我把笔放回原处——山脚灯还亮着，那一行还空着。' },
      { who: 'narrator', text: '等下一个够快、也肯落笔的人。' }
    ]
  },
  D: {
    id: 'D',
    title: '空行 · 山只认最快的手',
    tag: '结局 D',
    note: '山只认最快的手',
    rerunLabel: '再跑一趟（终章重来）',
    lines: [
      { who: 'narrator', text: '落笔模块只显示空行：1:12.68　〔　　〕，下面一行小字：山只认最快的手。' },
      { who: 'narrator', text: '隼转身，没再看你。' },
      { who: 'narrator', text: '你问过 {asks} 次，却没在该问的时候问出口。', cond: { asksMin: 2 } },
      { who: 'narrator', text: '〔结局 D · 空行 · 山只认最快的手〕' },
      { who: 'narrator', text: '〔结算面板按钮：再跑一趟（终章重来）——点击后 attempts[4]+1，账本保留，name_asked 清回 null；回到 4-P 重新问名：可改选「问」（无论名次保底 A），也可继续「不问」再冲第 1〕' },
      { who: 'narrator', text: '山只认最快的手——今晚那只手不是我的。' },
      { who: 'narrator', text: '那一行还空着，像我后视镜里没追上的一段路。' }
    ]
  }
};
