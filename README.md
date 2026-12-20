# Racing Film — 秋名山下山赛（纯代码 Three.js 项目）

以纯代码为主的赛车项目：几何、车体、音效由代码生成；可玩版为提升真实感引入了少量 CC0 资产（`web/assets/`：PolyHaven HDRI 天空、PolyHaven/ambientCG 的沥青与地表 PBR 贴图、Blender 渲染的松树/秋叶面片贴图；加载失败时自动回退到程序化贴图）。包含两条独立产物：

1. **可玩版游戏**：`web/index.html` 标题页（剧情模式 / 自由计时 / 章节选择）+ `web/play.html` —— 对标《极限竞速：地平线》风格、按真实秋名山（榛名山）比例做大的下山计时赛，5.0 km、29 个弯、5 连发卡弯、8 车同场。
2. **电影级短片管线**：`web/main.js` + `web/render.js` + `web/audio.py` + `web/mux.py` —— 离线逐帧渲染 Forza 风格夕阳海岸赛车镜头，12 秒成片在 `out_coast/`。

线上预览（ZCode Sites）：<https://coast-run-l7uz.zai.site>

---

## 快速开始（可玩版）

```bash
cd web
node server.js 8080 --open      # 默认 8080 端口，--open 自动打开浏览器
```

打开 <http://127.0.0.1:8080/> 进入标题页（剧情模式 / 自由计时，剧情模式按存档显示已解锁章节）；也可直接打开 <http://127.0.0.1:8080/play.html> 自由计时。页面上按 **Enter** 开始比赛。

自由计时可选四张经典下山赛道（标题页「经典赛道」卡片）：秋名山（默认，5.0 km / 29 弯）、赤城山（`play.html?track=akagi`，4.2 km / 19 弯）、妙义山（`play.html?track=myogi`，3.0 km / 19 弯）、伊吕波坂（`play.html?track=irohazaka`，4.4 km / 22 弯）。剧情模式固定使用秋名山。

### 操作

| 按键 | 功能 |
| --- | --- |
| `W` / `↑` | 油门 |
| `S` / `↓` | 刹车；停稳后继续按进入倒车 |
| `A` `D` / `←` `→` | 转向 |
| `Shift` | 氮气（N2O，有储量和锁定机制） |
| `Space` | 手刹漂移 |
| `R` | 重新开始 |
| `Enter` | 开始 / 重开 |

HUD 包含：名次、计时、进度条（按所选赛道长度）、小地图（赛道全景 + 发卡弯；窄长赛道自动旋转 90° 适配）、速度/挡位/转速、氮气条、漂移指示、最佳成绩（本地 localStorage，键名以 `akina_` 开头，每条赛道独立：`akina_best_5k` / `akina_best_akagi_4k` / `akina_best_myogi_3k` / `akina_best_irohazaka_4k`）。

### 玩法要点

- 赛道为按真实秋名山（榛名山）5–6 km、约 30 弯的规模做大的下山路：起步直道 → S 弯 → 约 90° 右转进入**五连发卡弯**（R≈20 m、左/右交替，约在 890–1744 m）→ 出弯后接约 2.7 km 的**上段中高速连续弯**（17 个左右交替的 sweepers，R≈65–300 m）→ 收尾一个 R≈17 m 的紧右弯（"沟渠弯"）→ 约 110 m 终点直道；整体一路下坡（入山 3%、弯道/上段 9%、收尾 6%，全程下降约 404 m）。
- 发卡弯需要用刹车/漂移通过，全油门会撞墙；高速撞/擦护栏会明显掉速（低速蹭墙掉速较缓）。
- 玩家与 7 台 AI 同场，发车格 2×4 交错排列，**玩家从第 3 位起步**（不再是最后一名）。
- 7 台 AI 各自有**不同的车身套件**：鹅颈大尾翼 / 高直柱 GT 翼 / 双层翼 / 鸭尾扰流 / 无尾翼碳唇，配合不同车顶进气口、鲨鱼鳍、尾灯布局（四圆灯/贯穿灯带/双横条）、排气（中置双出/四出/单出）、前铲侧翼、车身长宽高比例、轮毂与卡钳配色，并非只换颜色。
- AI 会按弯道曲率提前刹车、在发卡弯减速通过，并带有轻量橡皮筋平衡；AI 车轮会随车速滚动、前轮随变线转向。

---

## 目录结构

```
racing_film/
├─ README.md                 ← 本文件
├─ out_coast/                电影短片最终交付（mp4 / 预览 / 海报 / 联系表）
├─ out/                      早期 numpy 版实验输出（历史产物，可删）
├─ car_hyper*.py, coast.py, scene.py, car_art.py, car_forza.py
│                            早期 numpy/PIL 像素级渲染实验（已废弃分支，勿在此基础上扩展）
├─ tools/                    push_github_api.mjs（github.com 不通时走 REST API 推送）
├─ docs/story_mode/          剧情设计稿 + 线内基准标定脚本/数据
└─ web/
   ├─ play.html              可玩版页面（HUD / 覆盖层 / 控件）
   ├─ game.js                可玩版主逻辑：赛道生成、场景、物理、AI、相机、后处理、HUD、测试钩子
   ├─ car_detail.js          程序化车辆建模：车体 loft、套件（尾翼/尾灯/排气/车顶/前铲）、车轮、材质
   ├─ fx.js                  粒子池（烟雾/火花/氮气尾焰/速度线）
   ├─ track_props.js         赛道道具：发车/终点门架、旗子、200 m 距离牌、弯道诱导牌、广告牌、看台、地面积水反光、镜头光晕
   ├─ audio.js               WebAudio 程序化音效（引擎/风噪/轮胎/氮气/碰撞）
   ├─ server.js              零依赖静态服务器（node server.js [port] [--open]）
   ├─ qa_harness.js          无头 QA：puppeteer-core + Edge 加载游戏，跑全量断言并截图
   │
   ├─ main.js                电影短片场景（海岸夕阳、金门大桥、海面、棕榈等，视频管线专用）
   ├─ index.html             标题页（剧情模式 / 自由计时 / 经典赛道 + 章节选择）
   ├─ film.html              电影短片 HUD/页面（原 index.html）
   ├─ story.js / story_engine.js  剧情模式数据与引擎（?story=1）
   ├─ assets/                HDRI、PBR 贴图、树卡、剧情立绘/封面（CC0 + 生成）
   ├─ render.js              视频管线：本地起服务 → 无头 Edge 逐帧截图
   ├─ audio.py               视频声轨（程序化 PCM）
   ├─ mux.py                 ffmpeg 合帧 + 声轨 → mp4
   │
   ├─ node_modules/          three / puppeteer-core（npm 安装）
   ├─ package.json           "type": "commonjs"，依赖 three@0.170、puppeteer-core@23
   └─ .zcode-site/           ZCode Sites 部署 staging（静态站副本，勿手改）
```

> 注意：`main.js / film.html / render.js / audio.py / mux.py` 是**视频短片**管线；可玩版是 `index.html + play.html + game.js + car_detail.js + fx.js + track_props.js + audio.js + story.js + story_engine.js` 这一套。

---

## 运行环境

- Node.js ≥ 18（当前用 v24 验证）
- 浏览器：Chrome / Edge（WebGL2）；自动化截图使用 `puppeteer-core` 驱动本机 Edge：
  `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
- 无网络依赖；`three` 与 `puppeteer-core` 在 `web/node_modules`（`npm install` 可重建）；`web/assets/` 下为 CC0 贴图/HDRI/树卡（缺省时回退程序化贴图）。

## 测试 / QA

```bash
cd web
node qa_harness.js --mode quick    # 冒烟：加载无错、Enter 开赛、油门、重开
node qa_harness.js --mode full     # 22 项：倒车/手刹/漂移/氮气/挡位/自动驾驶完赛/HUD/截图…
node qa_harness.js --mode story    # 剧情模式 31 项：章节卡→对话→选项→开赛→结算→存档
node qa_harness.js --mode shots    # 自动跑一场并输出 qa_out/shot_*.jpg 供视觉检查
```

`qa_harness.js` 通过页面里的 `window.__game` 测试钩子（`state / player / aiCars / keys / resetRace / stepGame / renderNow / renderStats / cornerSpeedAt …`）驱动，不修改游戏逻辑。`qa_out/` 为测试产物（截图/日志），可随时删除，运行时会重新生成。

## 部署

游戏静态站部署到 ZCode Sites（站点已存在，无需 `--new`）：

```bash
cd web
node -e "const fs=require('fs'),p=require('path');for(const f of ['index.html','film.html','play.html','main.js','game.js','car_detail.js','track_props.js','fx.js','audio.js','story.js','story_engine.js'])fs.copyFileSync(f,p.join('.zcode-site/stage/site',f));"
node "<zcode-site skill>/scripts/zcode-site.mjs" deploy .zcode-site/stage
```

当前线上地址：<https://coast-run-l7uz.zai.site>

### Cloudflare（Pages / Workers 静态资源）

三步库已自带一份精简的 `web/vendor/three`（three.module.js + 用到的 addons，约 1.9 MB；`play.html`/`film.html` 的 import map 指向它。Cloudflare Pages 会忽略 `node_modules/` 目录，所以不能直接引用 `node_modules/three`）。

仓库根目录的 `wrangler.jsonc` 把 `./web/.zcode-site/stage/site`（与上面 ZCode Sites 部署共用同一份 stage，含 `assets/` 与 `vendor/three`）发布到 Cloudflare，没有后端脚本：

```bash
cd racing_film
# Cloudflare Pages（推荐，已创建项目 akina-downhill）
wrangler pages deploy web/.zcode-site/stage/site --project-name=akina-downhill --branch=main --commit-dirty=true
# Cloudflare Workers 静态资源（可选）
wrangler deploy
```

- Pages 线上地址：<https://akina-downhill.pages.dev>（本机 headless Edge 实测 play 页 `phase=ready`、Enter 开赛、零报错；`play.html` 会 308 到 `/play`，正常）
- Workers 地址：<https://akina-downhill.<account-subdomain>.workers.dev>（本机 curl 访问 `*.workers.dev` 超时，但 Wrangler 上传走 API 成功；国内网络建议用 Pages 或绑定自定义域名）
- 更新代码时先把 `web/` 改动同步进 `web/.zcode-site/stage/site` 再 deploy；ZCode Sites 的 `coast-run-l7uz.zai.site` 仍在线（注意 ZCode Sites 有周期流量配额，超额时需等下一周期或升级）

## 视频短片管线（可选）

```bash
cd web
node render.js          # 无头渲染 288 帧（约 0.2–0.25 s/帧）
python mux.py           # 合成 mp4（需要 ffmpeg；本机用 imageio_ffmpeg 的 ffmpeg）
```

成片：`out_coast/coast_forza_style.mp4`（12 s，带预览与海报）。34 MB 原片未纳入 git，仓库内保留 `out_coast/preview_540p.mp4`（540p 预览）与海报/联系表；原片用上面两条命令重新生成即可。

## 实现要点（维护提示）

- **赛道参数化**：赛道以“弧长 s = -z”为参数，由曲率剖面 κ(s) 积分得到航向与 XY 坐标（`AK` 表）。`roadFrame(z)` 返回世界坐标 + 切线/右向量 + yaw；所有道具、护栏、地形、AI、相机都基于它。世界坐标 z 与赛道参数 z 不是一回事，新代码务必用 `roadFrame().x/.z`，不要直接拿 `player.z` 当世界 z。
- **长度真值**：`COURSE_LEN = TRACK_DEFS[TRACK_ID].len`（默认秋名山 5000，`?track=akagi|myogi|irohazaka` 切换赛道）是唯一长度来源；终点 `FINISH_Z/ROAD_RANGE`、AI 弯速曲线、`aiCurvRaw` 夹取、地形/道路/护栏/树木/山脊范围、`track_props` 的终点门架/距离牌/广告牌/弯道诱导牌/看台、HUD 进度条刻度与文案都由它派生。换赛道只需在 `TRACK_DEFS` 里改 bend 列表、坡度剖面和长度（门架自动派生或显式给 `gateZ`）；地形网格行列数按赛道包围盒自适应（约 6–7 m × 3.6–4.8 m，上限 700 行）。`nearestRoad` 采用“粗扫每 4 个采样点 + ±10 点精扫”，避免长赛道远角处退化成全量遍历。
- **地形**：以最近赛道点高度为基底的高度场（x/z 网格），在路肩处下挖形成路基，远处叠加 fbm 形成山坡；两侧种植针叶树 + 秋色阔叶树（实例化，LOD 近/远两级）。
- **碰撞**：玩家/相机与护栏用“车身姿态感知净空”（甩尾时收窄横移极限）；车与车用真实包围盒（4.66 × 2.12 m）做对称位置修正，先横向后纵向，多趟迭代，保证车群拥挤时也不穿模。
- **相机**：追尾相机取赛道中心线后方 `roadFrame(player.z + cam.dist)` 的位置，在发卡弯中跟着弯走，不会切进山体/护栏；FOV 随速度/氮气/漂移变化。
- **渲染**：composer 以 0.8 分辨率渲染（`RENDER_SCALE`）再上采样到全屏，控制集成显卡帧率；Bloom + 调色 + 色差 + 速度线全部在 `game.js` 的 gradePass 中。
- **声音**：`audio.js` 纯 WebAudio 合成，第一次按键后解锁；可用页面右下角按钮静音/暂停。

## 已知限制

- 街机化侧向模型（不是完整轮胎物理）；倒车极速有限。
- AI 走脚本化车道 + 弯速曲线，不模拟悬挂/抓地极限。
- 画面为程序化低多边形美术风格，追求“地平线式氛围”，不等同写实渲染。
- `out/` 与根目录 `car_*.py / coast.py / scene.py` 属早期实验，保留仅为历史参考。
