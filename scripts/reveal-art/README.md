# 开牌美术（线稿、卡内背景）的来源与复现

开牌动画用两类图：墨线稿（`packages/web/src/assets/reveal/lineart/<gameType>/<assetId>.webp`）和卡内场景背景（`packages/web/src/assets/reveal/bg/<backgroundId>.webp`）。
线稿和背景的生成 prompt 在 [`prompts.md`](./prompts.md)；生成器给的原图归档在仓库根 `assets/reveal/raw/`（照 #546 立绘把原图存进 `assets/avatars/raw/` 的先例）。

## 线稿

- 原图：`assets/reveal/raw/lineart/<gameType>/<assetId>.webp`，是图像生成器直接给出的 9:16 墨线稿（米白纸上的黑墨）。
- 处理：`post-lineart.py` 按 cover 裁到 864×1536，转灰度、对比度 ×1.15，再以 `alpha = 255 − 灰度` 量化成 16 级，输出只有 alpha 的无损 WebP（RGB 恒为黑，不带颜色；CSS 用 `mask-image` 叠在 `--reveal-ink` 上上色）。

```sh
python3 scripts/reveal-art/post-lineart.py \
  assets/reveal/raw/lineart/werewolf/seer.webp \
  packages/web/src/assets/reveal/lineart/werewolf/seer.webp
```

- 新增一个角色：照 `prompts.md` 的模板写 prompt（角色设定逐字取 `docs/portrait-prompts.md`），参考图依次为该角色的现有立绘和狼人线稿的双色版（画法参考，见 `prompts.md`），原图存进 `raw/`，再跑上面的命令。`packages/web/src/__tests__/revealArtCoverage.contract.test.ts` 会要求引擎里每个可显示身份都有线稿，且目录里没有多余文件。
- 显示为别的身份的角色（狼人杀 `displayAs`，如灯影/酒鬼预言家）不画线稿：开牌显示的是伪装身份。
- 谁是卧底不按身份出图：`lineart/undercover/word.svg` 是手写的中性图形（对折纸条＋问号），只当遮罩用。

## 卡内背景

- 原图：`assets/reveal/raw/bg/grid-*.webp`。为省调用，几个场景拼在一张图里生成，格子之间是纯黑分隔线。
  - `grid-a.webp`（2×2）：wolf、god、villager、special
  - `grid-b.webp`（2×2）：avalon-good、avalon-evil、fibking、neutral
  - `grid-c-secrethitler.webp`（1×2）：secrethitler-liberal、secrethitler-fascist
- 彩色场景：`assets/reveal/raw/bg/scenes/<backgroundId>.webp`（400×600，从拼图切出的中间图，归档以便复现）。
- 入库成品：`packages/web/src/assets/reveal/bg/<backgroundId>.webp`，416×624 **墨灰版**（= 第 6 版原型 `prototype/art/r4/bg-*.webp`；用户 2026-12-04 18:19 定，彩色版阵营色隔桌可见，违背防偷看）。
- 处理分两步，都在 `post-bg.py`：
  1. `cut`：找到分隔线后切格，每格居中裁 2:3，缩到 400×600，存 WebP q80 → 彩色场景。
  2. `ink`：灰度 → 1%/99% 分位拉伸 → 从墨色到「纸色×0.63」线性映射 → 416×624，WebP q80。墨、纸两色从 `packages/web/src/theme/colors.ts` 的 `revealColors` 读，读不到即报错，颜色只有一份来源。

```sh
# 从拼图切彩色场景（例：秘密希特勒）
python3 scripts/reveal-art/post-bg.py cut assets/reveal/raw/bg/grid-c-secrethitler.webp 1x2 \
  assets/reveal/raw/bg/scenes secrethitler-liberal secrethitler-fascist
# 彩色场景 → 入库墨灰版
python3 scripts/reveal-art/post-bg.py ink assets/reveal/raw/bg/scenes packages/web/src/assets/reveal/bg \
  wolf god villager special avalon-good avalon-evil fibking neutral secrethitler-liberal secrethitler-fascist
# 只比对、不覆盖（把 ink 换成 verify）
```

- 已知：
  - `verify` 对全部 10 张入库文件复算，平均绝对误差 2.3–2.7/255（WebP 有损噪声）。
  - grid-a、grid-b 的 8 张彩色场景是在留脚本之前切的，裁切框没有记录，`cut` 重切与归档场景平均差约 14–27/255（构图相同、框略有偏移）；归档场景是用户看过的那一版，`ink` 以它为输入。以后重切这 8 张以本脚本为准。

## 墨晕边缘

- 成品：`packages/web/src/assets/reveal/ink/bloom.webp`（线稿透出的白色毛边圆）、`hole.webp`（收拢墨留下的黑色毛边洞），2048² 无损 WebP。参数唯一来源 `ink/inkEdges.json`（圆心、半径、`reach`、湍流/位移/模糊），烘焙脚本和开牌组件读同一个文件。
- `reach` 是烘焙方块的半边长（绘图单位）＝半径＋最大位移（scale 的一半）＋3σ 模糊，向上留余量：bloom 560＋35＋18＝613→620，hole 500＋30＋6＝536→545。
- 为什么用图片，不用运行时 SVG 滤镜（2026-12-05 iPhone 真机，Muse App 内 WKWebView，DPR 3）：
  - 线上写法（两个圆各挂 feTurbulence＋feDisplacementMap 滤镜，滤镜区域 -30%/160%）：线稿整块不画，开头整屏墨色只剩暗色标题。同一页面去掉滤镜就正常，把滤镜区域收小也能画出来。所以是「带滤镜的元素渲染尺寸过大时 WebKit 不画」。
  - WebKit 内部的上限数值和源码位置未核实。
  - 把滤镜区域收紧到圆本身＋位移＋模糊，真机 iPhone 上能画；但 Linux Playwright WebKit 下大屏（iPad Pro 11）和两个圆同时满尺寸的帧仍不画——收紧只是压低面积，没去掉这一类问题。烘焙后运行时没有 SVG 滤镜，结构上不碰这个上限；真机上烘焙版各帧都正常。
- 开牌组件在 `ready` 后才挂上墨迹层：首次查看时 `ready` 是图片解码完的时刻，入场动画也从这里开始（`data-ready`）；再次查看一开始就是 `ready`、不播入场，墨迹层照样挂上，只是纸面不画（透明度 0）；降低动效时的首次查看也一样不画纸面。曾在手写诊断页（不含 React）上见过 Linux Playwright WebKit「同一页面再次导航、图片已在缓存时遮罩全黑，解码后重插整段就正常」（CI run 47490437910），推测是遮罩不随图片解码重绘；2026-12-05 用真实开牌组件在 Linux WebKit（iPhone 13 设备描述，DPR 3）复核（CI run 47540521571、47540526321、47541464852）：墨迹层等 `ready` 再挂、先挂但场景透明、先挂且解码前就可见三种写法，进房首开和刷新后再开，墨迹段（冻结在 0.3／1.2／2.3／2.9 秒与实时 1.2／2.3 秒）全部正常，没有复现。另：翻牌之后 Linux Playwright WebKit 显示牌背、Chromium 显示正面。2026-12-05 复核（CI run 47552335111、47552937558、47553614927）：不冻结、等动画跑完再拍也是牌背（此时翻面元素的 transform 已是单位矩阵）；不播动画的「再次查看」也是牌背；页面里只放一张教科书写法的翻面卡（preserve-3d＋backface-visibility: hidden，同时写了 -webkit- 前缀）同样是牌背，Chromium 是正面。所以不是冻结做法的假象，也不是开牌组件的写法，是本项目设置下（只在 iPhone 13 设备描述下跑过）Linux WebKit 的 3D 渲染如此（内部原因未查）；WebKit 截图检查因此只冻结墨迹段。iOS WebKit 上是不是正面以真机为准。所以诊断页上的全黑原因未查清，不能当成组件必须先解码再挂的依据。

```sh
node scripts/reveal-art/bake-ink-edges.mjs   # Playwright Chromium 渲染 v6 的同一滤镜；重跑输出逐字节一致
```
