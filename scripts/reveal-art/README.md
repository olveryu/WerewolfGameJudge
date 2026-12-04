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
- 处理：`post-bg.py` 找到分隔线后切格，每格居中裁 2:3，缩到 400×600，存 WebP q80（彩色，压暗在 CSS 里做）。

```sh
python3 scripts/reveal-art/post-bg.py assets/reveal/raw/bg/grid-c-secrethitler.webp 1x2 \
  packages/web/src/assets/reveal/bg secrethitler-liberal secrethitler-fascist
# 只比对、不覆盖：
python3 scripts/reveal-art/post-bg.py verify assets/reveal/raw/bg/grid-a.webp 2x2 \
  packages/web/src/assets/reveal/bg wolf god villager special
```

- 已知：grid-c 两张用本脚本逐像素复现（平均误差约 3/255，仅 WebP 有损噪声）；grid-a、grid-b 的 8 张是在留脚本之前切的，当时裁切框没有记录，本脚本切出来与入库文件平均差约 14–27/255（构图相同、框略有偏移）。入库文件是用户看过的那一版，保持原样；以后重切这 8 张以本脚本为准。
