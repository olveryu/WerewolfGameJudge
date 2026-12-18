# 创建游戏入口图的来源与复现

创建游戏和选择游戏图鉴的入口页上，两只入口盒（主游戏、小游戏）的盒面插画（`packages/web/src/features/navigation/model/gamePicker.ts`）。图里没有任何具体游戏的元素，增减游戏不用重画。

- 原图：`assets/game-picker-entry/raw/<id>.webp`（`main`、`mini`），1088×1280，无损 WebP（图像生成器给出的 PNG 原样转存）。生成 prompt 见 [`prompts.md`](./prompts.md)。
- 入库成品：`packages/web/src/assets/game-picker-entry/<id>-<宽>.webp`，640 / 1088 两档，页面用 `srcset` + `sizes` 让浏览器只下一档。原图只有 1088 宽，不上采样。
- 处理：`export.py` 调用共用的 `scripts/lib/webp_export.py`（首页主插画用的同一份），Lanczos 缩放，WebP 质量 82；`mini` 在 82 下比首页主插画最小一档的平均体积重，降到 78。

```sh
# 重新导出全部 4 个文件
python3 scripts/game-picker-entry/export.py
# 只比对、不覆盖：任一入库文件与导出结果不一致即失败
python3 scripts/game-picker-entry/export.py --verify
```
