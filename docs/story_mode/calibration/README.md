# 剧情模式线内标定脚本（只读标定，不是游戏代码）

这些脚本用于复现 `story_design.md` §2.3 / §9.6.1 的基准数据。它们只通过无头 Edge 打开 `web/play.html`，调用 `window.__game.resetRace()` / `stepGame(1/60)`；不修改游戏代码、素材或存档，也不写入工作区。

## 文件

- `calib.js` → `out1.txt`：旧 QA 自动基准与第一轮干净循迹扫参（含 QA 自动+氮气 76.13 s / railHit 19）。
- `calib2.js` → `out2.txt`：更广的 factor / 走线 / 氮气扫参（含激进 f=1.20 → 83.87 s / railHit 16，线外）。
- `calib3.js` → `out3.txt`：全段 idle、QA 自动、干净循迹 f=1.0/1.05/1.10/1.15（含/不含氮气），以及 ch2 从 1780 m 平移格的章段基准（idle SILVER 57.30 s；快跑 49–52 s 时 AI 未完赛）。
- `calib4.js` → `out4.txt`：ch1 从 880 m 平移格（玩家 s=869）起步 3 秒测试（idle / 全油门 / QA 5 秒）与 ch2 1780 起步 3 秒。

## 运行

需要本机 Edge 与 `web/node_modules/puppeteer-core`；脚本内路径按当前工作区 `C:/Users/macan/Desktop/ai-projects/racing_film/web` 硬编码，换机器需改 `ROOT` 与 `EDGE`。

```bash
node calib.js  > out1.txt
node calib2.js > out2.txt
node calib3.js > out3.txt
node calib4.js > out4.txt
```

## 关键结果（详见 `story_design.md` §2.3）

- QA 自动+氮气：76.13–76.28 s，splits `[21.05, 40.55, 58.08]`，railHit 19，第 1 —— 超 ch3/ch4 作废线，只作线外参照。
- 干净循迹+氮气 f=1.10：85.95 s，splits `[25.27, 48.82, 66.65]`，railHit 0，第 1 —— 合法线内，四门新锚点（26.0 / 50.0 / 68.1 / 1:28.00）的基准。
- 干净循迹+氮气 f=1.05：88.07 s，splits `[26.10, 50.50, 68.37]`，railHit 0 —— 四门均差一点。
- 朴素无氮气 f=1.15：87.80 s，splits `[25.90, 49.70, 68.07]`，railHit 2，第 1 —— 第三门改 68.1 后四门全进。
- 干净无氮气 f=1.10：88.63 s，splits `[26.40, 50.57, 68.93]`，railHit 0，第 1 —— 不踩氮气也能拿 ch4 第 1。
- ch2 1780 m 段：idle SILVER 57.30 s / GREEN 57.75 s；快跑 f=1.0/1.1 49.63–50.52 s 时 AI 未完赛 → `predYin=0:57.50`，玩家先到走 2-29B。
- ch1 880 m 起步 3 s：全油门 railHit 0、s=909.1；原地不动会被后方 AI 追尾 crashHit 3（非 railHit/不入账）；QA 5 s 到 s=974.3、railHit 2（3.4 s 首次）。不卡死，但格位偏紧，见 §9.6.1 备选方案。

> 这些是自动司机标定，不是人类试玩；正式 `storyTick`/章节钩子落地后须按 `story_design.md` §9.6.2 T-17 重跑。
