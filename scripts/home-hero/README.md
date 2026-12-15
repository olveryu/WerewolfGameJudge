# 首页主插画的来源与复现

首页「创建房间」卡顶部的主插画共 10 幅（`r01`–`r10`），打开或刷新首页时随机取一幅，且不与上一次相同（`packages/web/src/features/home/model/homeHero.ts`；上一次的编号存在 `features/home/services/homeHeroStore.ts`，名单只在那里写一份）。

- 原图：`assets/home-hero/raw/<id>.webp`，1920×1280，无损 WebP（图像生成器给出的 PNG 原样转存）。生成 prompt 见 [`prompts.md`](./prompts.md)。
- 入库成品：`packages/web/src/assets/home-hero/<id>-<宽>.webp`，960 / 1440 / 1920 三档，页面用 `srcset` + `sizes` 让浏览器只下一档。
- 处理：`export.py` 用 Lanczos 缩放，WebP 质量 82；同质量下最重的 r04、r05、r07 降到 78，使三张的体积回到这一组的平均水平。

```sh
# 重新导出全部 30 个文件
python3 scripts/home-hero/export.py
# 只比对、不覆盖：任一入库文件与导出结果不一致即失败
python3 scripts/home-hero/export.py --verify
```

新增或替换一幅：照 `prompts.md` 的共用规则出图，原图存进 `assets/home-hero/raw/`，把编号加进 `homeHero.ts` 的名单（`export.py` 导出 `raw/` 里的每一幅），再跑上面的导出命令。
