# 开牌美术（线稿、卡内背景）的来源与复现

开牌动画用三类图：墨线稿（`packages/web/src/assets/reveal/lineart/<gameType>/<assetId>.webp`）、卡内场景背景（`packages/web/src/assets/reveal/bg/<backgroundId>.webp`）和发牌卡面的 1024px 立绘（`packages/web/src/assets/reveal/portrait/<gameType>/<assetId>.webp`，见文末「卡面立绘」）。
线稿和背景的生成 prompt 在 [`prompts.md`](./prompts.md)；生成器给的原图归档在仓库根 `assets/reveal/raw/`（照 #546 立绘把原图存进 `assets/avatars/raw/` 的先例）。

## 线稿

- 原图：`assets/reveal/raw/lineart/<gameType>/<assetId>.webp`，是图像生成器直接给出的 9:16 墨线稿（米白纸上的黑墨）。
- 处理：`post-lineart.py` 按 cover 裁到 864×1536，转灰度、对比度 ×1.15，再以 `alpha = 255 − 灰度` 量化成 16 级，输出只有 alpha 的无损 WebP（RGB 恒为黑，不带颜色；CSS 用 `mask-image` 叠在 `--reveal-ink` 上上色）。

```sh
python3 scripts/reveal-art/post-lineart.py \
  assets/reveal/raw/lineart/werewolf/seer.webp \
  packages/web/src/assets/reveal/lineart/werewolf/seer.webp
```

- 新增一个角色：照 `prompts.md` 的模板写 prompt（角色设定逐字取 `docs/portrait-prompts.md`），参考图依次为该角色的现有立绘和狼人线稿的双色版（画法参考，见 `prompts.md`），原图存进 `raw/`，再跑上面的命令。`packages/web/src/__tests__/revealArtCoverage.contract.test.ts` 会要求引擎里每个可显示身份都有线稿、每张线稿都是 864×1536，且目录里没有多余文件。
- 显示为别的身份的角色（狼人杀 `displayAs`，如灯影/酒鬼预言家）不画线稿：开牌显示的是伪装身份。
- 谁是卧底不按身份出图：平民、卧底、白板共用一张中性的「神秘人」线稿 `lineart/undercover/mystery.webp`（prompt 见 `prompts.md`），和其他线稿走同一条处理命令。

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

## 卡面立绘（1024px）

- 开牌发出的卡在手机上撑满约 312px 高，3 倍屏要约 936 物理像素，512px 立绘发虚；只有这张卡用 1024px，图鉴、介绍卡、夜晚步骤等其他地方仍用 `assets/avatars/web/` 的 512px（用户 2026-12-05 03:41 定：1024 只用于开牌卡，仓库原图存档 `assets/avatars/raw/` 仍是 512）。
- 成品：`packages/web/src/assets/reveal/portrait/<gameType>/<assetId>.webp`，1024×1024，WebP q80（与 `scripts/process_avatars.py` 同一质量；那个脚本只出 512/128，1024 由下面两个脚本直接编码）。只收开牌会显示的身份，清单与线稿相同（62 个）：显示为别的身份的角色、谁是卧底（卡面是字），抽卡头像都不收。
- 来源：#546 去卡通立绘的生成原图（1600×1600），不在仓库里（仓库只存 512 的抠图结果）。#546 的抠图流程先缩到 1024 抠图、最后一步才缩到 512；`cut1024.py` 就是那份流程原样去掉最后一步，没有重画：

```sh
# 依赖（逐字节复现入库文件须同版本，见下）；输出以 .webp 结尾即按成品编码（WebP q80），.png 为无损中间图
python3 scripts/reveal-art/cut1024.py <原图> packages/web/src/assets/reveal/portrait/<gameType>/<id>.webp
```

- 逐字节复现依赖版本（2026-12-05 入库时的环境，实测）：Python 3.12.3、Pillow 13.0.0（内含 libwebp 1.6.0）、numpy 2.5.5、rembg 2.0.87（u2netp 模型）、onnxruntime 1.32.0。WebP 编码结果随 libwebp 版本变：同一张 1024 中间图用 Pillow 10.2.0（libwebp 1.3.2）按 q80 编码，与入库文件不一致。

- 当年在 512 上又做过后处理的 5 张：`awakenedGargoyle`（觉醒石像鬼）、`dancer`（舞者）、`psychic`（通灵师）、`sequencePrince`（序列王子）用了去白块脚本（#546 工作目录里的一次性脚本，没进仓库），`blank`（白板）手工补白；只留下仓库里的 512 结果。按比例重跑去白块对不上，还会抠掉石像鬼火焰的白芯。改用 `transfer1024.py`，把仓库 512 当修图记录：512 上比复跑结果透明很多的地方是「清掉的背景」，不透明很多的是「补成不透明」，两块区域放大到 1024 套用。

```sh
python3 scripts/reveal-art/cut1024.py <原图> /tmp/<id>.png
python3 scripts/reveal-art/transfer1024.py /tmp/<id>.png assets/avatars/web/<id>.webp <原图> \
  packages/web/src/assets/reveal/portrait/<gameType>/<id>.webp
```

- 核对（2026-12-05，以 main 的 512 为准，1024 成品缩回 512 比）：核对的是 #546 重画的全部 71 张立绘（其中开牌会显示的 62 张入库，其余 9 张开牌不会显示，不入库）。66 张直接复跑的透明度与仓库完全一致，颜色均差 1.5–3.0/255；5 张后处理图里白板 2.10、序列王子 2.86 在同一范围；**觉醒石像鬼 4.25、舞者 4.18、通灵师 2.97**（透明度均差 0.67/1.99/0.86）略高，差异只在当年被清掉的白底边缘一圈（1024 抠图缩小后与当年在 512 上抠的边缘不完全重合），画面本身相同。
