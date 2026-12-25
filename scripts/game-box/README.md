# 桌游盒图的来源与复现

创建游戏与选择游戏图鉴（入口页、主游戏页、小游戏页）上，每只盒子是一张照片级 3/4 视角的桌游盒渲染图，等比立在柜子层板上（`packages/web/src/features/navigation/model/gameBoxArt.ts`，游戏的 `GameModePresentation.boxArt`）。

- 原图：`assets/game-box/raw/<id>.webp`，`<id>` 是游戏类型；`main`、`mini` 是入口页的两只大盒。竖盒 1024×1280、狼人杀横盒 1536×1024，无损 WebP（生成器给出的 PNG 原样转存）。生成 prompt 与逐张目检规则见 [`prompts.md`](./prompts.md)；入口盒的封面画归档在 `assets/game-box/entry-cover/`。
- 去底：`cutout.py`。原图是纯白无缝背景上的商品照，盒子整只不透明，接触阴影转成半透明黑，盒身用自身像素的凸包描边，浅色封面（天空、湖面）不会被当成背景挖空。裁切统一为盒身外框，左侧只留盒身宽 5% 的阴影并渐隐，所以同宽排的盒子盒身一样大，不随渲染时阴影长短变化。
- 瞎掰王：模型画不出「掰」，出无字盒后用 `compose_title.py` 以 Noto Serif CJK 透视贴字（参数见 `prompts.md`）。
- 猜猜我是谁：由 `compose_forehead.py` 用游戏的卡牌插画合成，不经图像生成（见 `prompts.md`）。
  它的首页主画 `packages/web/src/assets/game-art/forehead.webp`（960×640，有损 WebP）由 `compose_forehead_art.py` 用同一套卡牌插画合成，直接写成入库文件，不经 `export.py`；正中是盒图的侦探，不画问号：战绩页只有 40 像素，问号会被看成缺图。
- 入库成品：`packages/web/src/assets/game-box/<id>-<宽>.webp`，440 / 880 两档（带透明），页面用 `srcset` + `sizes` 让浏览器只下一档；去底后每张都宽于 880，不上采样。`sizes.json` 记录每张去底后的宽高，页面据此给 `<img>` 写 `width`/`height`，图片未到时盒位不跳动。
- 处理：`export.py` 调用共用的 `scripts/lib/webp_export.py`（首页主插画用的同一份），Lanczos 缩放，WebP 质量 82。

```sh
# 重新导出全部文件与 sizes.json
python3 scripts/game-box/export.py
# 只比对、不覆盖：任一入库文件与导出结果不一致即失败
python3 scripts/game-box/export.py --verify
# 重新合成猜猜我是谁的首页主画
python3 scripts/game-box/compose_forehead_art.py
```

依赖：Pillow、NumPy、SciPy（与 `scripts/mythic-ink/` 相同）。

## 新游戏

新游戏按 `prompts.md` 的画法锁出盒图，原图放进 `assets/game-box/raw/<gameId>.webp`，跑 `export.py`，在 `home.ts` 的 `boxArt` 填 `gameBoxArt('<gameId>')`。缺图时页面加载即报错（fail fast），不会退回别的图。
